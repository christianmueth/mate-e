import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { expandBusy } from "@/lib/calendarPlanner";
import { findFreeSlots } from "@/lib/assistant/tools";

/**
 * Conflict detection (build guide, Feature 4): before an event is saved, find what it
 * overlaps (repeating events included) and two free alternatives of the same length
 * inside working hours, starting from the chosen time.
 */

export type Conflict = { id: string; title: string; start: string; end: string };
export type ConflictReport = { conflicts: Conflict[]; alternatives: Array<{ start: string; end: string }> };

const DAY_MS = 86_400_000;

export async function findConflicts(userId: string, start: Date, end: Date, options: { excludeEventId?: string | null } = {}) {
  const events = await prisma.calendarEvent.findMany({
    where: {
      userId, deletedAt: null, allDay: false, startsAt: { lt: end },
      ...(options.excludeEventId ? { id: { not: options.excludeEventId } } : {}),
      OR: [
        { recurrence: "NONE", endsAt: { gt: start } },
        { recurrence: { not: "NONE" }, OR: [{ recurrenceUntil: null }, { recurrenceUntil: { gte: new Date(start.getTime() - DAY_MS) } }] },
      ],
    },
    select: { id: true, title: true, startsAt: true, endsAt: true, recurrence: true, recurrenceUntil: true },
    take: 200,
  });
  const conflicts: Conflict[] = [];
  for (const event of events) {
    const hit = expandBusy([event], start, end).find((block) => block.start < end && block.end > start);
    if (hit) conflicts.push({ id: event.id, title: event.title, start: hit.start.toISOString(), end: hit.end.toISOString() });
    if (conflicts.length >= 3) break;
  }
  return conflicts;
}

/** Overlaps for a proposed time, with two free alternatives when there are any. */
export async function checkEventTime(
  userId: string,
  timeZone: string,
  start: Date,
  end: Date,
  options: { excludeEventId?: string | null; now?: Date } = {}
): Promise<ConflictReport> {
  const conflicts = await findConflicts(userId, start, end, options);
  if (!conflicts.length) return { conflicts, alternatives: [] };
  const now = options.now ?? new Date();
  const from = new Date(Math.max(now.getTime(), start.getTime() - 2 * 3_600_000));
  const slots = await findFreeSlots(
    { userId, timeZone, projectId: "", projectTitle: "", email: null },
    { from, to: new Date(from.getTime() + 14 * DAY_MS), durationMinutes: Math.round((end.getTime() - start.getTime()) / 60_000), count: 2, excludeEventId: options.excludeEventId ?? undefined }
  ).catch(() => []);
  return { conflicts, alternatives: slots.map((slot) => ({ start: slot.start.toISOString(), end: slot.end.toISOString() })) };
}

/**
 * 409 with the overlaps and alternatives, or null when the time is free. The client saves
 * anyway by sending allowConflict: true.
 */
export async function conflictResponse(userId: string, timeZone: string, start: Date, end: Date, excludeEventId?: string) {
  const report = await checkEventTime(userId, timeZone, start, end, { excludeEventId });
  if (!report.conflicts.length) return null;
  const names = report.conflicts.map((item) => `"${item.title}"`).join(", ");
  return NextResponse.json({ ok: false, error: `This overlaps ${names}.`, conflict: report }, { status: 409 });
}
