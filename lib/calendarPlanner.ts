import { localDay, zonedTimeToUtc } from "@/lib/assistant/time";

export type Availability = {
  workdays: number[];
  startMinutes: number;
  endMinutes: number;
};

export type PlannerEvent = {
  startsAt: Date;
  endsAt: Date;
  recurrence: string;
  recurrenceUntil: Date | null;
};

export type ProposedBlock = {
  title: string;
  startsAt: string;
  endsAt: string;
};

export const DEFAULT_AVAILABILITY: Availability = {
  workdays: [1, 2, 3, 4, 5],
  startMinutes: 9 * 60,
  endMinutes: 17 * 60,
};

export function sanitizeAvailability(value: unknown): Availability {
  if (!value || typeof value !== "object" || Array.isArray(value)) return DEFAULT_AVAILABILITY;
  const record = value as Record<string, unknown>;
  const workdays = Array.isArray(record.workdays)
    ? [...new Set(record.workdays.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6))].sort()
    : DEFAULT_AVAILABILITY.workdays;
  const startMinutes = Number(record.startMinutes);
  const endMinutes = Number(record.endMinutes);
  return {
    workdays: workdays.length ? workdays : DEFAULT_AVAILABILITY.workdays,
    startMinutes: Number.isInteger(startMinutes) && startMinutes >= 0 && startMinutes < 24 * 60 ? startMinutes : DEFAULT_AVAILABILITY.startMinutes,
    endMinutes: Number.isInteger(endMinutes) && endMinutes > 0 && endMinutes <= 24 * 60 ? endMinutes : DEFAULT_AVAILABILITY.endMinutes,
  };
}

/** Busy intervals from events, with recurring events expanded inside [from, to). */
export function expandBusy(events: Array<{ startsAt: Date; endsAt: Date; recurrence: string; recurrenceUntil: Date | null }>, from: Date, to: Date) {
  const blocks: Array<{ start: Date; end: Date }> = [];
  for (const event of events) {
    const duration = event.endsAt.getTime() - event.startsAt.getTime();
    if (event.recurrence === "NONE") {
      if (event.endsAt > from && event.startsAt < to) blocks.push({ start: event.startsAt, end: event.endsAt });
      continue;
    }
    for (let start = new Date(event.startsAt), guard = 0; start < to && guard < 800; guard++) {
      if (event.recurrenceUntil && start > event.recurrenceUntil) break;
      const end = new Date(start.getTime() + duration);
      if (end > from) blocks.push({ start: new Date(start), end });
      if (event.recurrence === "DAILY") start.setUTCDate(start.getUTCDate() + 1);
      else if (event.recurrence === "WEEKLY") start.setUTCDate(start.getUTCDate() + 7);
      else start.setUTCMonth(start.getUTCMonth() + 1);
    }
  }
  return blocks.sort((a, b) => a.start.getTime() - b.start.getTime());
}

const SLOT_STEP_MS = 30 * 60_000;
const MIN_BLOCK_MINUTES = 30;

/** Free stretches inside working hours, in the user's time zone, between from and to. */
export function freeIntervals({
  availability,
  events,
  from,
  to,
  timeZone,
}: {
  availability: Availability;
  events: PlannerEvent[];
  from: Date;
  to: Date;
  timeZone: string;
}) {
  const busy = expandBusy(events, from, to);
  const intervals: Array<{ start: Date; end: Date }> = [];
  for (let dayCursor = new Date(from); dayCursor <= to; dayCursor = new Date(dayCursor.getTime() + 86_400_000)) {
    const day = localDay(dayCursor, timeZone);
    if (!availability.workdays.includes(day.weekday)) continue;
    const dayStart = zonedTimeToUtc(day.year, day.month, day.day, Math.floor(availability.startMinutes / 60), availability.startMinutes % 60, timeZone);
    const dayEnd = zonedTimeToUtc(day.year, day.month, day.day, Math.floor(availability.endMinutes / 60), availability.endMinutes % 60, timeZone);
    let cursor = new Date(Math.max(dayStart.getTime(), Math.ceil(from.getTime() / SLOT_STEP_MS) * SLOT_STEP_MS));
    const limit = new Date(Math.min(dayEnd.getTime(), to.getTime()));
    for (const block of busy) {
      if (block.end <= cursor || block.start >= limit) continue;
      if (block.start > cursor) intervals.push({ start: cursor, end: block.start });
      cursor = new Date(Math.max(cursor.getTime(), Math.ceil(block.end.getTime() / SLOT_STEP_MS) * SLOT_STEP_MS));
    }
    if (cursor < limit) intervals.push({ start: cursor, end: limit });
  }
  // A long day can be visited twice when DST shifts the cursor; drop duplicates.
  const seen = new Set<string>();
  return intervals.filter((interval) => {
    const key = `${interval.start.getTime()}-${interval.end.getTime()}`;
    if (seen.has(key) || interval.end.getTime() - interval.start.getTime() < MIN_BLOCK_MINUTES * 60_000) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Book totalMinutes of focused time before the deadline. The whole amount goes in one
 * block when any free stretch is long enough (earliest first). Otherwise it uses the
 * longest free stretches, so the work is split into as few blocks as possible.
 */
export function buildConflictFreeProposal({
  title,
  deadline,
  totalMinutes,
  availability,
  events,
  timeZone = "UTC",
  now = new Date(),
}: {
  title: string;
  deadline: Date;
  totalMinutes: number;
  availability: Availability;
  events: PlannerEvent[];
  timeZone?: string;
  now?: Date;
}): { blocks: ProposedBlock[] } | { blocks: ProposedBlock[]; error: string } {
  if (availability.endMinutes <= availability.startMinutes) return { blocks: [], error: "Set an availability end time after the start time." };
  const free = freeIntervals({ availability, events, from: now, to: deadline, timeZone });
  const minutesOf = (interval: { start: Date; end: Date }) => Math.floor((interval.end.getTime() - interval.start.getTime()) / 60_000);
  const block = (start: Date, minutes: number): ProposedBlock => ({
    title,
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + minutes * 60_000).toISOString(),
  });

  const whole = free.find((interval) => minutesOf(interval) >= totalMinutes);
  if (whole) return { blocks: [block(whole.start, totalMinutes)] };

  const available = free.reduce((sum, interval) => sum + minutesOf(interval), 0);
  if (available < totalMinutes) {
    return { blocks: [], error: "There is not enough free time before this deadline with your availability preferences." };
  }

  const chosen: ProposedBlock[] = [];
  let remaining = totalMinutes;
  for (const interval of [...free].sort((a, b) => minutesOf(b) - minutesOf(a) || a.start.getTime() - b.start.getTime())) {
    if (remaining <= 0) break;
    let minutes = Math.min(minutesOf(interval), remaining);
    // Avoid leaving a sliver under 30 minutes for a later block.
    if (remaining - minutes > 0 && remaining - minutes < MIN_BLOCK_MINUTES) minutes = remaining - MIN_BLOCK_MINUTES;
    if (minutes < MIN_BLOCK_MINUTES && minutes < remaining) continue;
    chosen.push(block(interval.start, minutes));
    remaining -= minutes;
  }
  if (remaining > 0) return { blocks: [], error: "There is not enough free time before this deadline with your availability preferences." };
  return { blocks: chosen.sort((a, b) => a.startsAt.localeCompare(b.startsAt)) };
}
