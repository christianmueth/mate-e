import { prisma } from "@/lib/db";
import { callLLMResult } from "@/lib/aiClient";
import { formatSchedule, nextRunAt } from "@/lib/schedule";
import { describeGoalProgress, goalProgress, occurrencesOf, type GoalEvent } from "@/lib/goalProgress";
import { goalEventSelect } from "@/lib/projectGoals";

/**
 * The weekly review (build guide, Feature 6): event progress per goal, what slipped
 * (events missed or not checked off this week), and one suggested adjustment for next
 * week. The facts come from code; the model only writes the words and picks the adjustment.
 */

const DAY_MS = 86_400_000;

/** on_track: events done this week · behind: events slipped this week · past_target: open past its date. */
export type ReviewStatus = "on_track" | "behind" | "past_target" | "no_events" | "done";

export type ReviewGoal = {
  id: string;
  title: string;
  projectTitle: string;
  share: number | null;
  done: number;
  total: number;
  completedThisWeek: number;
  status: ReviewStatus;
  summary: string;
  targetDate: string | null;
};

export type ReviewData = {
  goals: ReviewGoal[];
  /** Events this week that were missed or never checked off. */
  slipped: Array<{ taskId: string; title: string; projectTitle: string; dueAt: string }>;
  completedThisWeek: number;
  adjustment: string;
  timeZone: string;
};

export type ReviewResult = { status: "READY" | "SKIPPED"; title: string; body: string; data: ReviewData };

export const WEEKLY_REVIEW_SCHEDULE = formatSchedule({ hour: 16, minute: 0, days: [5] });

/** Creates the Friday review once. A review the user deleted stays deleted. */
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

/** Goals in the user's active projects, with their linked events (sub-step events included). */
async function reviewInputs(userId: string, now: Date) {
  const goals = await prisma.planTask.findMany({
    where: {
      userId, deletedAt: null, parentId: null,
      project: { deletedAt: null, status: { in: ["ACTIVE", "PAUSED"] } },
      OR: [{ status: { not: "DONE" } }, { completedAt: { gte: new Date(now.getTime() - 7 * DAY_MS) } }],
    },
    orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: 40,
    select: {
      id: true, title: true, dueAt: true, status: true,
      project: { select: { title: true } },
      subtasks: { where: { deletedAt: null }, select: { id: true } },
    },
  });
  const ownerOf = new Map<string, string>();
  for (const goal of goals) {
    ownerOf.set(goal.id, goal.id);
    for (const sub of goal.subtasks) ownerOf.set(sub.id, goal.id);
  }
  const events = ownerOf.size
    ? await prisma.calendarEvent.findMany({ where: { userId, deletedAt: null, taskId: { in: [...ownerOf.keys()] } }, select: goalEventSelect, take: 2000 })
    : [];
  const byGoal = new Map<string, GoalEvent[]>();
  for (const event of events) {
    const goalId = ownerOf.get(event.taskId!)!;
    byGoal.set(goalId, [...(byGoal.get(goalId) ?? []), event]);
  }
  return { goals, byGoal };
}

export async function buildWeeklyReview(userId: string, timeZone: string, now = new Date()): Promise<ReviewResult> {
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
  const { goals, byGoal } = await reviewInputs(userId, now);

  const slipped: ReviewData["slipped"] = [];
  const reviewGoals: ReviewGoal[] = goals.map((goal) => {
    const events = byGoal.get(goal.id) ?? [];
    const progress = goalProgress(events, now);
    const slippedHere = events
      .flatMap((event) => occurrencesOf(event, now))
      .filter((item) => item.end >= weekAgo && item.end <= now && item.outcome !== "done");
    for (const item of slippedHere) slipped.push({ taskId: goal.id, title: item.title, projectTitle: goal.project.title, dueAt: item.start.toISOString() });
    const status: ReviewStatus = goal.status === "DONE" ? "done"
      : goal.dueAt && goal.dueAt < now ? "past_target"
      : !progress.planned ? "no_events"
      : slippedHere.length > progress.doneThisWeek ? "behind"
      : "on_track";
    return {
      id: goal.id,
      title: goal.title,
      projectTitle: goal.project.title,
      share: progress.share,
      done: progress.done,
      total: progress.planned,
      completedThisWeek: progress.doneThisWeek,
      status,
      summary: status === "done" ? "achieved" : describeGoalProgress(progress),
      targetDate: goal.dueAt?.toISOString() ?? null,
    };
  });
  slipped.sort((a, b) => a.dueAt.localeCompare(b.dueAt));

  const data: ReviewData = {
    goals: reviewGoals,
    slipped: slipped.slice(0, 8),
    completedThisWeek: reviewGoals.reduce((sum, goal) => sum + goal.completedThisWeek, 0),
    adjustment: "",
    timeZone,
  };
  const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone, month: "long", day: "numeric" }).format(now);
  const title = `Weekly review · ${dateLabel}`;
  if (!data.goals.length) {
    return { status: "SKIPPED", title, body: "There are no active goals to review.", data };
  }

  const fallbackAdjustment = suggestAdjustment(data);
  const written = await writeReview(userId, data, now);
  data.adjustment = written?.adjustment || fallbackAdjustment;
  const body = written?.review || fallbackReview(data);
  return { status: "READY", title, body, data };
}

/** A plain rule-based adjustment, used when the model is unavailable. */
export function suggestAdjustment(data: ReviewData) {
  const past = data.goals.find((goal) => goal.status === "past_target");
  if (past) return `"${past.title}" is past its target date. Pick a new date you can keep, or mark it achieved if it's done.`;
  const behind = data.goals.find((goal) => goal.status === "behind");
  if (behind) return `"${behind.title}" had events slip this week. Book a shorter event early next week so it gets done.`;
  const empty = data.goals.find((goal) => goal.status === "no_events");
  if (empty) return `"${empty.title}" has no events on the calendar. Book its first one so progress can be tracked.`;
  return "Keep the same pace next week.";
}

function fallbackReview(data: ReviewData) {
  const lines = [`You completed ${data.completedThisWeek} event${data.completedThisWeek === 1 ? "" : "s"} this week.`];
  const atRisk = data.goals.filter((goal) => goal.status === "behind" || goal.status === "past_target").length;
  if (atRisk) lines.push(`${atRisk} goal${atRisk === 1 ? " needs" : "s need"} attention.`);
  return lines.join(" ");
}

const WRITER_PROMPT = `You are Mate-E, a warm, practical planning assistant. Write the user's Friday weekly review from the facts given. Goals are worked on through calendar events the user checks off.
- "review": two short sentences, at most 40 words, plain text, no headings, no markdown, no bullet symbols. First how the week went overall, then the one thing that matters most: the biggest win or the goal most at risk.
- The user sees every goal's progress and everything that slipped in a list right below, so don't go through them.
- "adjustment": exactly one concrete change for next week, one sentence of at most 25 words, aimed at the goal most at risk or the biggest slip.
- Use only the facts given. Never invent goals, events, numbers or dates.
Return JSON: {"review": "...", "adjustment": "..."}`;

async function writeReview(userId: string, data: ReviewData, now: Date) {
  const day = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: data.timeZone, month: "short", day: "numeric" }).format(new Date(iso));
  const facts = [
    `Today: ${day(now.toISOString())}`,
    `Events done this week, all goals: ${data.completedThisWeek}`,
    "Goals:",
    ...data.goals.map((goal) => [
      `- ${goal.title} [${goal.projectTitle}]: ${goal.summary}`,
      `status ${goal.status.replace("_", " ")}`,
      `${goal.completedThisWeek} done this week`,
      goal.targetDate ? `target ${day(goal.targetDate)}` : "no target date",
    ].join("; ")),
    data.slipped.length ? `Slipped (missed or not checked off this week): ${data.slipped.map((item) => `${item.title} [${item.projectTitle}] on ${day(item.dueAt)}`).join("; ")}` : "Nothing slipped.",
    `Suggested adjustment if nothing better fits: ${suggestAdjustment(data)}`,
  ].join("\n");

  const result = await callLLMResult(
    [{ role: "system", content: WRITER_PROMPT }, { role: "user", content: facts }],
    450,
    0.5,
    { responseFormat: { type: "json_object" }, timeoutMs: 30_000, run: { feature: "weekly_review", trigger: "schedule", userId } }
  );
  if (!result.ok) return null;
  try {
    const parsed = JSON.parse(result.content) as { review?: unknown; adjustment?: unknown };
    const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\*\*/g, "").trim().slice(0, max) : "");
    const review = clean(parsed.review, 1400);
    return review ? { review, adjustment: clean(parsed.adjustment, 400) } : null;
  } catch {
    return null;
  }
}
