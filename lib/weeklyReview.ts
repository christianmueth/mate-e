import { prisma } from "@/lib/db";
import { callLLMResult } from "@/lib/aiClient";
import { describeProgress, listGoals, type GoalView, type ProgressStatus } from "@/lib/goals";

/**
 * The weekly review (build guide, Feature 6): progress per goal, what slipped, and one
 * suggested adjustment for next week. The facts come from code; the model only writes
 * the words and picks the adjustment from them.
 */

const DAY_MS = 86_400_000;

export type ReviewGoal = {
  id: string;
  title: string;
  share: number | null;
  done: number;
  total: number;
  completedThisWeek: number;
  perWeek: number;
  status: ProgressStatus;
  daysDelta: number | null;
  summary: string;
  targetDate: string | null;
  habits: Array<{ title: string; streak: number }>;
};

export type ReviewData = {
  goals: ReviewGoal[];
  slipped: Array<{ taskId: string; title: string; projectTitle: string; dueAt: string }>;
  completedThisWeek: number;
  adjustment: string;
  timeZone: string;
};

export type ReviewResult = { status: "READY" | "SKIPPED"; title: string; body: string; data: ReviewData };

function reviewGoal(goal: GoalView): ReviewGoal {
  const progress = goal.progress;
  return {
    id: goal.id,
    title: goal.title,
    share: progress.share,
    done: progress.done,
    total: progress.total,
    completedThisWeek: progress.completedThisWeek,
    perWeek: progress.perWeek,
    status: progress.status,
    daysDelta: progress.daysDelta,
    summary: describeProgress(progress),
    targetDate: goal.targetDate,
    habits: progress.habits.filter((habit) => habit.streak > 0).map((habit) => ({ title: habit.title, streak: habit.streak })),
  };
}

export async function buildWeeklyReview(userId: string, timeZone: string, now = new Date()): Promise<ReviewResult> {
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
  const [goals, slippedTasks, completedThisWeek] = await Promise.all([
    listGoals(userId, { now }),
    // Slipped: due during the past week and still open.
    prisma.planTask.findMany({
      where: { userId, deletedAt: null, status: { not: "DONE" }, dueAt: { gte: weekAgo, lt: now }, project: { deletedAt: null } },
      orderBy: { dueAt: "asc" },
      take: 20,
      select: { id: true, title: true, dueAt: true, recurrenceRule: true, project: { select: { title: true, goalId: true } } },
    }),
    prisma.planTask.count({ where: { userId, deletedAt: null, status: "DONE", completedAt: { gte: weekAgo } } }),
  ]);

  const slipped = slippedTasks
    // Missed habit instances are reported as broken streaks, not slipped work.
    .filter((task) => !task.recurrenceRule)
    // Work toward a goal first.
    .sort((a, b) => Number(Boolean(b.project.goalId)) - Number(Boolean(a.project.goalId)))
    .slice(0, 5)
    .map((task) => ({ taskId: task.id, title: task.title, projectTitle: task.project.title, dueAt: task.dueAt!.toISOString() }));

  const data: ReviewData = {
    goals: goals.map(reviewGoal),
    slipped,
    completedThisWeek,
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
  const late = data.goals.filter((goal) => goal.status === "behind" || goal.status === "past_target")
    .sort((a, b) => (a.daysDelta ?? 0) - (b.daysDelta ?? 0))[0];
  if (late?.status === "past_target") return `"${late.title}" is past its target date. Pick a new date you can keep, or cut the remaining tasks down to what matters.`;
  if (late) return `"${late.title}" is ${late.summary}. Block time for its next task early next week.`;
  if (data.slipped.length) return `Give "${data.slipped[0].title}" a new due date, or drop it if it no longer matters.`;
  const empty = data.goals.find((goal) => goal.status === "no_tasks");
  if (empty) return `"${empty.title}" has no tasks yet. Plan its first milestone so progress can be measured.`;
  return "Keep the same pace next week.";
}

function fallbackReview(data: ReviewData) {
  const lines = [`You finished ${data.completedThisWeek} task${data.completedThisWeek === 1 ? "" : "s"} this week.`];
  for (const goal of data.goals) {
    const share = goal.share === null ? "" : ` (${Math.round(goal.share * 100)}% done)`;
    lines.push(`${goal.title}: ${goal.summary}${share}.`);
  }
  if (data.slipped.length) lines.push(`Slipped: ${data.slipped.map((task) => task.title).join(", ")}.`);
  return lines.join(" ");
}

const WRITER_PROMPT = `You are Mate-E, a warm, practical planning assistant. Write the user's Friday weekly review from the facts given.
- "review": at most 120 words, plain text, no headings, no markdown, no bullet symbols. One line on the week overall, then each goal's progress in a short sentence (use the progress words given, like "3 days behind"), then what slipped if anything. Mention habit streaks briefly if given.
- "adjustment": exactly one concrete change for next week, one sentence, aimed at the goal most at risk or the biggest slip.
- Use only the facts given. Never invent tasks, numbers or dates.
Return JSON: {"review": "...", "adjustment": "..."}`;

async function writeReview(userId: string, data: ReviewData, now: Date) {
  const day = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: data.timeZone, month: "short", day: "numeric" }).format(new Date(iso));
  const facts = [
    `Today: ${day(now.toISOString())}`,
    `Tasks finished this week, all projects: ${data.completedThisWeek}`,
    "Goals:",
    ...data.goals.map((goal) => [
      `- ${goal.title}: ${goal.summary}`,
      goal.total ? `${goal.done} of ${goal.total} tasks done` : "",
      `${goal.completedThisWeek} done this week, ${goal.perWeek} per week on average`,
      goal.targetDate ? `target ${day(goal.targetDate)}` : "no target date",
      goal.habits.length ? `habits: ${goal.habits.map((habit) => `${habit.title} ${habit.streak} in a row`).join(", ")}` : "",
    ].filter(Boolean).join("; ")),
    data.slipped.length ? `Slipped (due this week, not done): ${data.slipped.map((task) => `${task.title} [${task.projectTitle}], due ${day(task.dueAt)}`).join("; ")}` : "Nothing slipped.",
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
