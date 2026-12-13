import { prisma } from "@/lib/db";
import { currentStreak } from "@/lib/recurrence";
import { formatSchedule, nextRunAt } from "@/lib/schedule";

/**
 * Goals and progress (build guide, Feature 6). A goal sits above projects: it has a why,
 * a target date and a measure, and the projects linked to it are its milestones. Progress
 * is computed in code from those projects' tasks, never by the model.
 */

export const GOAL_STATUSES = ["ACTIVE", "ACHIEVED", "DROPPED"] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];
export const MAX_ACTIVE_GOALS = 12;

const DAY_MS = 86_400_000;
/** Ahead or behind by fewer days than this reads as "on track". */
const ON_TRACK_DAYS = 2;

export class GoalError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Progress

export type ProgressTask = {
  id: string;
  title: string;
  projectId: string;
  status: string;
  dueAt: Date | null;
  completedAt: Date | null;
  recurrenceRule: string | null;
  streak: number;
};

export type ProgressStatus = "no_tasks" | "done" | "ahead" | "on_track" | "behind" | "past_target" | "no_date";

export type GoalProgress = {
  total: number;
  done: number;
  /** Share of milestone tasks done, 0–1; null with no tasks yet. */
  share: number | null;
  completedThisWeek: number;
  /** Tasks finished per week, averaged over the last four weeks (or since the goal began). */
  perWeek: number;
  /** Share that should be done by now if work were spread evenly up to the target date. */
  expectedShare: number | null;
  /** Positive: days ahead of the target date; negative: days behind. */
  daysDelta: number | null;
  status: ProgressStatus;
  /** When the remaining tasks finish at the current pace. */
  projectedFinish: string | null;
  milestones: Array<{ projectId: string; title: string; done: number; total: number }>;
  habits: Array<{ taskId: string; title: string; streak: number }>;
};

/**
 * Progress for one goal from its projects' tasks. Recurring tasks are habits: they are
 * reported with their streak but left out of the done share, since each completion
 * creates the next instance and the share would never move.
 */
export function computeProgress(
  goal: { createdAt: Date; targetDate: Date | null },
  projects: Array<{ id: string; title: string }>,
  tasks: ProgressTask[],
  now: Date
): GoalProgress {
  const milestoneTasks = tasks.filter((task) => !task.recurrenceRule);
  const total = milestoneTasks.length;
  const done = milestoneTasks.filter((task) => task.status === "DONE").length;
  const share = total ? done / total : null;

  const weekAgo = now.getTime() - 7 * DAY_MS;
  const completedThisWeek = milestoneTasks.filter((task) => task.completedAt && task.completedAt.getTime() > weekAgo).length;
  // Pace over the last four weeks, or since the goal began when that is shorter (at least a week).
  const windowMs = Math.max(7 * DAY_MS, Math.min(28 * DAY_MS, now.getTime() - goal.createdAt.getTime()));
  const inWindow = milestoneTasks.filter((task) => task.completedAt && task.completedAt.getTime() > now.getTime() - windowMs).length;
  const perWeek = Math.round((inWindow / (windowMs / (7 * DAY_MS))) * 10) / 10;

  let expectedShare: number | null = null;
  let daysDelta: number | null = null;
  let status: ProgressStatus;
  if (!total) status = "no_tasks";
  else if (done === total) status = "done";
  else if (!goal.targetDate) status = "no_date";
  else if (now >= goal.targetDate) {
    status = "past_target";
    daysDelta = -Math.ceil((now.getTime() - goal.targetDate.getTime()) / DAY_MS);
  } else {
    const span = Math.max(DAY_MS, goal.targetDate.getTime() - goal.createdAt.getTime());
    expectedShare = Math.min(1, Math.max(0, (now.getTime() - goal.createdAt.getTime()) / span));
    daysDelta = Math.round(((share ?? 0) - expectedShare) * (span / DAY_MS));
    status = daysDelta >= ON_TRACK_DAYS ? "ahead" : daysDelta <= -ON_TRACK_DAYS ? "behind" : "on_track";
  }

  const remaining = total - done;
  const projectedFinish = remaining > 0 && perWeek > 0
    ? new Date(now.getTime() + (remaining / perWeek) * 7 * DAY_MS).toISOString()
    : null;

  const milestones = projects.map((project) => {
    const own = milestoneTasks.filter((task) => task.projectId === project.id);
    return { projectId: project.id, title: project.title, done: own.filter((task) => task.status === "DONE").length, total: own.length };
  });
  const habits = tasks
    .filter((task) => task.recurrenceRule && task.status !== "DONE")
    .map((task) => ({ taskId: task.id, title: task.title, streak: currentStreak(task, now) }))
    .sort((a, b) => b.streak - a.streak)
    .slice(0, 5);

  return { total, done, share, completedThisWeek, perWeek, expectedShare, daysDelta, status, projectedFinish, milestones, habits };
}

/** "3 days ahead", "5 days behind", "on track"... in plain words. */
export function describeProgress(progress: GoalProgress) {
  const days = (count: number) => `${count} day${count === 1 ? "" : "s"}`;
  switch (progress.status) {
    case "no_tasks": return "no tasks yet";
    case "done": return "all tasks done";
    case "no_date": return `${progress.done} of ${progress.total} tasks done`;
    case "past_target": return `past the target date by ${days(-(progress.daysDelta ?? 0))}`;
    case "ahead": return `${days(progress.daysDelta ?? 0)} ahead`;
    case "behind": return `${days(-(progress.daysDelta ?? 0))} behind`;
    default: return "on track";
  }
}

// ---------------------------------------------------------------------------
// Reading

const goalSelect = {
  id: true, title: true, why: true, targetDate: true, metric: true, status: true, createdAt: true, updatedAt: true,
  projects: { where: { deletedAt: null }, select: { id: true, title: true }, orderBy: { createdAt: "asc" as const } },
};

export type GoalView = {
  id: string;
  title: string;
  why: string | null;
  targetDate: string | null;
  metric: string | null;
  status: string;
  createdAt: string;
  projects: Array<{ id: string; title: string }>;
  progress: GoalProgress;
};

export async function listGoals(userId: string, options: { includeClosed?: boolean; now?: Date } = {}): Promise<GoalView[]> {
  const now = options.now ?? new Date();
  const goals = await prisma.goal.findMany({
    where: { userId, deletedAt: null, ...(options.includeClosed ? {} : { status: "ACTIVE" }) },
    orderBy: [{ status: "asc" }, { targetDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    select: goalSelect,
    take: 50,
  });
  const projectIds = goals.flatMap((goal) => goal.projects.map((project) => project.id));
  const tasks = projectIds.length
    ? await prisma.planTask.findMany({
      where: { userId, projectId: { in: projectIds }, deletedAt: null },
      select: { id: true, title: true, projectId: true, status: true, dueAt: true, completedAt: true, recurrenceRule: true, streak: true },
      take: 5000,
    })
    : [];
  return goals.map((goal) => {
    const ids = new Set(goal.projects.map((project) => project.id));
    return {
      id: goal.id,
      title: goal.title,
      why: goal.why,
      targetDate: goal.targetDate?.toISOString() ?? null,
      metric: goal.metric,
      status: goal.status,
      createdAt: goal.createdAt.toISOString(),
      projects: goal.projects,
      progress: computeProgress(goal, goal.projects, tasks.filter((task) => ids.has(task.projectId)), now),
    };
  });
}

// ---------------------------------------------------------------------------
// Writing

export type GoalInput = {
  title?: unknown;
  why?: unknown;
  targetDate?: unknown;
  metric?: unknown;
  status?: unknown;
};

/** A YYYY-MM-DD target is stored at noon UTC so it shows as the same day everywhere. */
export function parseTargetDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const text = String(value).trim();
  const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  const date = day ? new Date(Date.UTC(+day[1], +day[2] - 1, +day[3], 12)) : new Date(text);
  if (Number.isNaN(date.getTime())) throw new GoalError("The target date isn't a valid date.");
  return date;
}

function parseGoalInput(input: GoalInput, { partial }: { partial: boolean }) {
  const data: { title?: string; why?: string | null; targetDate?: Date | null; metric?: string | null; status?: string } = {};
  if (input.title !== undefined || !partial) {
    const title = typeof input.title === "string" ? input.title.replace(/\s+/g, " ").trim().slice(0, 160) : "";
    if (!title) throw new GoalError("Give the goal a name.");
    data.title = title;
  }
  if (input.why !== undefined) data.why = typeof input.why === "string" ? input.why.trim().slice(0, 600) || null : null;
  if (input.metric !== undefined) data.metric = typeof input.metric === "string" ? input.metric.trim().slice(0, 200) || null : null;
  const target = parseTargetDate(input.targetDate);
  if (target !== undefined) data.targetDate = target;
  if (input.status !== undefined) {
    const status = String(input.status).toUpperCase();
    if (!(GOAL_STATUSES as readonly string[]).includes(status)) throw new GoalError("Unknown goal status.");
    data.status = status;
  }
  return data;
}

export async function ownedGoal(userId: string, goalId: string) {
  const goal = await prisma.goal.findFirst({ where: { id: goalId, userId, deletedAt: null }, select: { id: true, title: true, why: true, targetDate: true, metric: true, status: true } });
  if (!goal) throw new GoalError("Goal not found.", 404);
  return goal;
}

export async function createGoal(userId: string, input: GoalInput & { projectIds?: unknown }, timeZone?: string | null) {
  const data = parseGoalInput(input, { partial: false });
  const active = await prisma.goal.count({ where: { userId, deletedAt: null, status: "ACTIVE" } });
  if (active >= MAX_ACTIVE_GOALS) throw new GoalError(`You can have up to ${MAX_ACTIVE_GOALS} active goals. Mark one achieved or drop it first.`, 403);
  const goal = await prisma.goal.create({ data: { userId, title: data.title!, why: data.why ?? null, targetDate: data.targetDate ?? null, metric: data.metric ?? null } });
  if (Array.isArray(input.projectIds)) await setGoalProjects(userId, goal.id, input.projectIds);
  // The weekly review reports on goals, so the first goal turns it on.
  await ensureWeeklyReview(userId, timeZone ?? null);
  return goal;
}

export async function updateGoal(userId: string, goalId: string, input: GoalInput & { projectIds?: unknown }) {
  const before = await ownedGoal(userId, goalId);
  const data = parseGoalInput(input, { partial: true });
  if (data.status === "ACTIVE" && before.status !== "ACTIVE") {
    const active = await prisma.goal.count({ where: { userId, deletedAt: null, status: "ACTIVE" } });
    if (active >= MAX_ACTIVE_GOALS) throw new GoalError(`You can have up to ${MAX_ACTIVE_GOALS} active goals.`, 403);
  }
  const goal = Object.keys(data).length ? await prisma.goal.update({ where: { id: goalId }, data }) : await prisma.goal.findUniqueOrThrow({ where: { id: goalId } });
  if (Array.isArray(input.projectIds)) await setGoalProjects(userId, goalId, input.projectIds);
  return { goal, before };
}

/** Soft delete; its projects stay and are unlinked. Returns the unlinked ids for undo. */
export async function deleteGoal(userId: string, goalId: string) {
  await ownedGoal(userId, goalId);
  const linked = await prisma.workspaceProject.findMany({ where: { userId, goalId }, select: { id: true } });
  await prisma.$transaction([
    prisma.workspaceProject.updateMany({ where: { userId, goalId }, data: { goalId: null } }),
    prisma.goal.update({ where: { id: goalId }, data: { deletedAt: new Date() } }),
  ]);
  return { projectIds: linked.map((project) => project.id) };
}

/** Make exactly these projects (the user's own, not deleted) the goal's milestones. */
export async function setGoalProjects(userId: string, goalId: string, projectIds: unknown[]) {
  const ids = [...new Set(projectIds.filter((id): id is string => typeof id === "string" && Boolean(id)))].slice(0, 50);
  const owned = ids.length
    ? await prisma.workspaceProject.findMany({ where: { id: { in: ids }, userId, deletedAt: null }, select: { id: true } })
    : [];
  const keep = owned.map((project) => project.id);
  await prisma.$transaction([
    prisma.workspaceProject.updateMany({ where: { userId, goalId, id: { notIn: keep } }, data: { goalId: null } }),
    prisma.workspaceProject.updateMany({ where: { userId, id: { in: keep } }, data: { goalId } }),
  ]);
  return keep;
}

/** Link one project to a goal (or unlink it with null). Returns the previous goal id. */
export async function linkProjectToGoal(userId: string, projectId: string, goalId: string | null) {
  const project = await prisma.workspaceProject.findFirst({ where: { id: projectId, userId, deletedAt: null }, select: { id: true, title: true, goalId: true } });
  if (!project) throw new GoalError("Project not found.", 404);
  if (goalId) await ownedGoal(userId, goalId);
  await prisma.workspaceProject.update({ where: { id: projectId }, data: { goalId } });
  return { project, previousGoalId: project.goalId };
}

// ---------------------------------------------------------------------------
// Weekly review instruction

export const WEEKLY_REVIEW_SCHEDULE = formatSchedule({ hour: 16, minute: 0, days: [5] });

/**
 * The default "Weekly review" scheduled instruction for Friday afternoon. Created once,
 * with the first goal; if the user later removes it, it is not brought back.
 */
export async function ensureWeeklyReview(userId: string, timeZone: string | null) {
  const existing = await prisma.scheduledInstruction.findFirst({ where: { userId, kind: "weekly_review" }, orderBy: { createdAt: "asc" } });
  if (existing) return existing.deletedAt ? null : existing;
  const zone = timeZone
    || (await prisma.scheduledInstruction.findFirst({ where: { userId, kind: "briefing", deletedAt: null }, select: { timeZone: true } }))?.timeZone
    || "UTC";
  return prisma.scheduledInstruction.create({
    data: {
      userId,
      kind: "weekly_review",
      title: "Weekly review",
      instruction: "Review my week: progress on each goal, what slipped, and one suggested adjustment for next week.",
      schedule: WEEKLY_REVIEW_SCHEDULE,
      timeZone: zone,
      nextRunAt: nextRunAt(WEEKLY_REVIEW_SCHEDULE, zone, new Date()),
      enabled: true,
      emailEnabled: true,
    },
  });
}
