import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { goalProgress, occurrencesOf, readOutcomes, uncheckedOccurrences, type GoalEvent, type GoalProgress, type Outcome } from "@/lib/goalProgress";

/**
 * A project's goals (stored as top-level PlanTask rows) with progress from their calendar
 * events. Events linked to a goal's older sub-steps count toward the goal too.
 */

export const goalEventSelect = {
  id: true, title: true, taskId: true, startsAt: true, endsAt: true, timezone: true,
  recurrence: true, recurrenceUntil: true, outcomes: true, allDay: true,
} satisfies Prisma.CalendarEventSelect;

export type ProjectGoal = {
  id: string;
  title: string;
  description: string | null;
  dueAt: string | null;
  status: string;
  priority: number;
  completedAt: string | null;
  position: number;
  progress: GoalProgress;
};

export type CheckIn = { eventId: string; goalId: string; goalTitle: string; title: string; date: string; start: string; end: string };

const DAY_MS = 86_400_000;

export async function listProjectGoals(userId: string, projectId: string, now = new Date()) {
  const goals = await prisma.planTask.findMany({
    where: {
      userId, projectId, deletedAt: null, parentId: null,
      OR: [{ status: { not: "DONE" } }, { completedAt: { gte: new Date(now.getTime() - 14 * DAY_MS) } }],
    },
    // The user's own order (drag to reorder on the Do page).
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    take: 60,
    select: {
      id: true, title: true, description: true, dueAt: true, status: true, priority: true, completedAt: true, position: true,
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

  const views: ProjectGoal[] = goals.map((goal) => ({
    id: goal.id,
    title: goal.title,
    description: goal.description,
    dueAt: goal.dueAt?.toISOString() ?? null,
    status: goal.status,
    priority: goal.priority,
    completedAt: goal.completedAt?.toISOString() ?? null,
    position: goal.position,
    progress: goalProgress(byGoal.get(goal.id) ?? [], now),
  }));

  const openIds = new Set(goals.filter((goal) => goal.status !== "DONE").map((goal) => goal.id));
  const titles = new Map(goals.map((goal) => [goal.id, goal.title]));
  const checkIns: CheckIn[] = uncheckedOccurrences(events.filter((event) => openIds.has(ownerOf.get(event.taskId!)!)), now)
    .slice(0, 10)
    .map((occurrence) => {
      const goalId = ownerOf.get(occurrence.taskId!)!;
      return {
        eventId: occurrence.eventId,
        goalId,
        goalTitle: titles.get(goalId) ?? "",
        title: occurrence.title,
        date: occurrence.date,
        start: occurrence.start.toISOString(),
        end: occurrence.end.toISOString(),
      };
    });
  return { goals: views, checkIns };
}

export class OutcomeError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/**
 * Check off one occurrence of an event as done or missed (null clears it). Only
 * occurrences that have started can be checked off. Returns the previous outcome for undo.
 */
export async function setEventOutcome(userId: string, eventId: string, date: string, outcome: Outcome | null, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new OutcomeError("date must be YYYY-MM-DD.");
  const event = await prisma.calendarEvent.findFirst({
    where: { id: eventId, userId, deletedAt: null },
    select: { ...goalEventSelect, updatedAt: true, externalSyncedAt: true },
  });
  if (!event) throw new OutcomeError("Event not found.", 404);
  const occurrence = occurrencesOf(event, now).find((item) => item.date === date);
  if (!occurrence) throw new OutcomeError("That event hasn't started yet, or isn't on that date.");
  const outcomes = readOutcomes(event.outcomes);
  const previous = outcomes[date] ?? null;
  if (outcome) outcomes[date] = outcome;
  else delete outcomes[date];
  // A check-off isn't an edit for Google: keep an in-sync event in sync.
  const inSync = Boolean(event.externalSyncedAt && event.updatedAt <= event.externalSyncedAt);
  const stamp = new Date();
  await prisma.calendarEvent.update({
    where: { id: event.id },
    data: { outcomes, updatedAt: stamp, ...(inSync ? { externalSyncedAt: stamp } : {}) },
  });
  return { eventId: event.id, title: event.title, taskId: event.taskId, date, previous, outcome };
}
