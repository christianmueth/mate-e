import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { track } from "@/lib/analytics";
import { findFreeSlots } from "@/lib/assistant/tools";
import { localDay, safeTimeZone, zonedTimeToUtc } from "@/lib/assistant/time";
import type { BriefingData } from "@/lib/briefing";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { syncGoogleSoon } from "@/lib/googleCalendarSync";
import { completeTask, getTask, TaskError } from "@/lib/tasks";
import { readOutcomes } from "@/lib/goalProgress";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIONS = ["done", "snooze", "calendar", "reschedule", "undo"] as const;
type Action = (typeof ACTIONS)[number];

// POST /api/briefings/:id/act — one-click actions on a briefing item:
// { taskId, action: "done" | "snooze" | "calendar" } and { action: "undo", undo: <token from the earlier call> }.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = ACTIONS.includes(body.action as Action) ? (body.action as Action) : null;
    if (!action) return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });

    const run = await prisma.scheduledRun.findFirst({ where: { id, userId }, select: { id: true, data: true, clickedAt: true } });
    if (!run) return NextResponse.json({ ok: false, error: "Briefing not found." }, { status: 404 });
    const data = (run.data ?? {}) as unknown as BriefingData;
    const timeZone = safeTimeZone(data.timeZone);

    if (action === "undo") return undo(userId, body.undo);
    if (action === "reschedule") {
      if (!run.clickedAt) await prisma.scheduledRun.update({ where: { id: run.id }, data: { clickedAt: new Date() } });
      return reschedule(userId, data, timeZone, typeof body.eventId === "string" ? body.eventId : "");
    }

    const taskId = typeof body.taskId === "string" ? body.taskId : "";
    const task = taskId ? await getTask(userId, taskId) : null;
    if (!task) return NextResponse.json({ ok: false, error: "That task no longer exists." }, { status: 404 });
    if (!run.clickedAt) await prisma.scheduledRun.update({ where: { id: run.id }, data: { clickedAt: new Date() } });
    void track(userId, "briefing_action", { projectId: task.projectId, properties: { action } }).catch(() => undefined);

    if (action === "done") {
      if (task.status === "DONE") return NextResponse.json({ ok: true, message: `Already done: ${task.title}` });
      await completeTask(userId, task.id);
      return NextResponse.json({ ok: true, message: `Done: ${task.title}`, undo: { kind: "reopen", taskId: task.id, status: task.status } });
    }

    if (action === "snooze") {
      const now = new Date();
      const today = localDay(now, timeZone);
      const next = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));
      const tomorrow = { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
      const keep = task.dueAt ? localDay(task.dueAt, timeZone) : null;
      const minutes = keep ? keep.minutes : 17 * 60;
      const dueAt = zonedTimeToUtc(tomorrow.year, tomorrow.month, tomorrow.day, Math.floor(minutes / 60), minutes % 60, timeZone);
      await prisma.planTask.update({ where: { id: task.id }, data: { dueAt } });
      return NextResponse.json({ ok: true, message: `Moved to tomorrow: ${task.title}`, undo: { kind: "due", taskId: task.id, dueAt: task.dueAt?.toISOString() ?? null } });
    }

    // calendar: book the suggested slot, or the next free one if it has passed or is taken.
    const item = (data.items ?? []).find((entry) => entry.taskId === task.id);
    const minutes = Math.min(120, Math.max(30, task.estimateMinutes ?? 45));
    const now = new Date();
    let start = item?.slotStart ? new Date(item.slotStart) : null;
    let end = item?.slotEnd ? new Date(item.slotEnd) : null;
    const ctx = { userId, projectId: task.projectId, projectTitle: "", timeZone, email: null };
    if (start && end && start > now) {
      const free = await findFreeSlots(ctx, { from: start, to: end, durationMinutes: Math.round((end.getTime() - start.getTime()) / 60_000), count: 1 });
      if (!free.length) start = end = null;
    } else {
      start = end = null;
    }
    if (!start || !end) {
      const [slot] = await findFreeSlots(ctx, { from: now, to: new Date(now.getTime() + 3 * 86_400_000), durationMinutes: minutes, count: 1 });
      if (!slot) return NextResponse.json({ ok: false, error: "No free time in the next three days. Pick a time on the Plan page." }, { status: 409 });
      start = slot.start;
      end = slot.end;
    }
    const event = await prisma.calendarEvent.create({
      data: { userId, projectId: task.projectId, taskId: task.id, title: task.title, startsAt: start, endsAt: end, timezone: timeZone },
      select: { id: true },
    });
    const label = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" }).format(start);
    syncGoogleSoon(userId);
    return NextResponse.json({ ok: true, message: `Added to your calendar: ${label}`, undo: { kind: "event", eventId: event.id } });
  } catch (error) {
    if (error instanceof TaskError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Briefings] action failed:", error);
    return NextResponse.json({ ok: false, error: "That didn't work. Try again." }, { status: 500 });
  }
}

async function undo(userId: string, raw: unknown) {
  const token = (raw ?? {}) as { kind?: string; taskId?: string; status?: string; dueAt?: string | null; eventId?: string; oldEventId?: string; oldDate?: string; oldOutcome?: string | null };
  if (token.kind === "reopen" && token.taskId) {
    const status = ["TODO", "DOING", "WAITING"].includes(String(token.status)) ? String(token.status) : "TODO";
    await prisma.planTask.updateMany({ where: { id: token.taskId, userId }, data: { status, completedAt: null } });
  } else if (token.kind === "due" && token.taskId) {
    await prisma.planTask.updateMany({ where: { id: token.taskId, userId }, data: { dueAt: token.dueAt ? new Date(token.dueAt) : null } });
  } else if (token.kind === "event" && token.eventId) {
    await prisma.calendarEvent.updateMany({ where: { id: token.eventId, userId, deletedAt: null }, data: { deletedAt: new Date() } });
    // A rescheduled event: put the old one's check-off back as it was.
    if (token.oldEventId && token.oldDate) {
      const old = await prisma.calendarEvent.findFirst({ where: { id: token.oldEventId, userId }, select: { id: true, outcomes: true } });
      if (old) {
        const outcomes = readOutcomes(old.outcomes);
        if (token.oldOutcome === "missed") outcomes[token.oldDate] = "missed";
        else delete outcomes[token.oldDate];
        await prisma.calendarEvent.update({ where: { id: old.id }, data: { outcomes } });
      }
    }
  } else {
    return NextResponse.json({ ok: false, error: "Nothing to undo." }, { status: 400 });
  }
  syncGoogleSoon(userId);
  return NextResponse.json({ ok: true, message: "Undone." });
}

/**
 * Move a missed event to the time the briefing offered (or the next free time if that has
 * gone): a new event for the same goal, and the missed one is marked missed.
 */
async function reschedule(userId: string, data: BriefingData, timeZone: string, eventId: string) {
  const item = (data.reschedules ?? []).find((entry) => entry.eventId === eventId);
  if (!item) return NextResponse.json({ ok: false, error: "That event isn't in this briefing." }, { status: 404 });
  const old = await prisma.calendarEvent.findFirst({
    where: { id: item.eventId, userId, deletedAt: null },
    select: { id: true, title: true, description: true, projectId: true, taskId: true, startsAt: true, endsAt: true, outcomes: true, reminderMinutes: true, reminderEmail: true },
  });
  if (!old) return NextResponse.json({ ok: false, error: "That event no longer exists." }, { status: 404 });
  const goal = old.taskId ? await prisma.planTask.findFirst({ where: { id: old.taskId, userId, deletedAt: null }, select: { id: true, dueAt: true } }) : null;
  if (!goal) return NextResponse.json({ ok: false, error: "Its goal no longer exists." }, { status: 404 });

  const now = new Date();
  const minutes = Math.max(15, Math.round((old.endsAt.getTime() - old.startsAt.getTime()) / 60_000));
  const ctx = { userId, projectId: old.projectId, projectTitle: "", timeZone, email: null };
  let start: Date | null = new Date(item.slotStart);
  let end: Date | null = new Date(item.slotEnd);
  if (start <= now || !(await findFreeSlots(ctx, { from: start, to: end, durationMinutes: minutes, count: 1 })).length) {
    const limit = goal.dueAt && goal.dueAt > now ? goal.dueAt : new Date(now.getTime() + 7 * 86_400_000);
    const [slot] = await findFreeSlots(ctx, { from: now, to: limit, durationMinutes: minutes, count: 1 });
    start = slot?.start ?? null;
    end = slot?.end ?? null;
  }
  if (!start || !end) return NextResponse.json({ ok: false, error: "No free time before the goal's target date. Pick a time on the calendar." }, { status: 409 });

  const event = await prisma.calendarEvent.create({
    data: {
      userId, projectId: old.projectId, taskId: goal.id, title: old.title, description: old.description,
      startsAt: start, endsAt: end, timezone: timeZone, reminderMinutes: old.reminderMinutes, reminderEmail: old.reminderEmail,
    },
    select: { id: true },
  });
  const outcomes = readOutcomes(old.outcomes);
  const oldOutcome = outcomes[item.date] ?? null;
  if (oldOutcome !== "missed") {
    outcomes[item.date] = "missed";
    await prisma.calendarEvent.update({ where: { id: old.id }, data: { outcomes } });
  }
  void track(userId, "briefing_action", { projectId: old.projectId, properties: { action: "reschedule" } }).catch(() => undefined);
  syncGoogleSoon(userId);
  const label = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" }).format(start);
  return NextResponse.json({
    ok: true,
    message: `Moved "${old.title}" to ${label}`,
    undo: { kind: "event", eventId: event.id, oldEventId: old.id, oldDate: item.date, oldOutcome },
  });
}
