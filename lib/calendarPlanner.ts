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
    const start = new Date(event.startsAt);
    // Jump close to the window first, so an old daily event still reaches it.
    const periodDays = event.recurrence === "DAILY" ? 1 : event.recurrence === "WEEKLY" ? 7 : 0;
    if (periodDays && start.getTime() + duration < from.getTime()) {
      const skip = Math.floor((from.getTime() - start.getTime() - duration) / (periodDays * 86_400_000));
      if (skip > 0) start.setUTCDate(start.getUTCDate() + skip * periodDays);
    }
    for (let guard = 0; start < to && guard < 800; guard++) {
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

/**
 * Each local calendar day from the day containing `from` through the day containing `to`.
 * Steps by calendar date, not 24 hours, so a DST change never skips or repeats a day.
 */
export function localDaysBetween(from: Date, to: Date, timeZone: string) {
  const first = localDay(from, timeZone);
  const days: Array<{ year: number; month: number; day: number; weekday: number }> = [];
  for (let offset = 0; offset < 400; offset++) {
    const date = new Date(Date.UTC(first.year, first.month - 1, first.day + offset));
    const parts = { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), weekday: date.getUTCDay() };
    if (zonedTimeToUtc(parts.year, parts.month, parts.day, 0, 0, timeZone) > to) break;
    days.push(parts);
  }
  return days;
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
  extraBusy = [],
}: {
  availability: Availability;
  events: PlannerEvent[];
  from: Date;
  to: Date;
  timeZone: string;
  /** More times to keep free, e.g. slots of a suggestion the user asked to replace. */
  extraBusy?: Array<{ start: Date; end: Date }>;
}) {
  const busy = [...expandBusy(events, from, to), ...extraBusy].sort((a, b) => a.start.getTime() - b.start.getTime());
  const intervals: Array<{ start: Date; end: Date }> = [];
  for (const day of localDaysBetween(from, to, timeZone)) {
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
  // Drop duplicates and stretches too short to use.
  const seen = new Set<string>();
  return intervals.filter((interval) => {
    const key = `${interval.start.getTime()}-${interval.end.getTime()}`;
    if (seen.has(key) || interval.end.getTime() - interval.start.getTime() < MIN_BLOCK_MINUTES * 60_000) return false;
    seen.add(key);
    return true;
  });
}

/** What the user asked for when re-suggesting ("mornings only, not Friday, 2h max"). */
export type SchedulingPreferences = {
  timeOfDay?: "any" | "morning" | "afternoon" | "evening";
  /** 0 = Sunday ... 6 = Saturday. */
  avoidWeekdays?: number[];
  maxBlockMinutes?: number | null;
  /** Local date YYYY-MM-DD; nothing earlier. */
  notBefore?: string | null;
};

export function sanitizePreferences(value: unknown): SchedulingPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  const timeOfDay = ["morning", "afternoon", "evening"].includes(String(record.timeOfDay)) ? (record.timeOfDay as SchedulingPreferences["timeOfDay"]) : "any";
  const avoidWeekdays = Array.isArray(record.avoidWeekdays)
    ? [...new Set(record.avoidWeekdays.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))]
    : [];
  const max = Number(record.maxBlockMinutes);
  const notBefore = typeof record.notBefore === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.notBefore) ? record.notBefore : null;
  return {
    timeOfDay,
    avoidWeekdays,
    maxBlockMinutes: Number.isFinite(max) && max >= MIN_BLOCK_MINUTES ? Math.min(Math.round(max / 15) * 15, 12 * 60) : null,
    notBefore,
  };
}

/** Narrow working hours and days to the user's preferences. */
function applyPreferences(availability: Availability, preferences: SchedulingPreferences): Availability {
  let { startMinutes, endMinutes } = availability;
  if (preferences.timeOfDay === "morning") endMinutes = Math.min(endMinutes, 12 * 60);
  if (preferences.timeOfDay === "afternoon") startMinutes = Math.max(startMinutes, 12 * 60);
  if (preferences.timeOfDay === "evening") {
    startMinutes = Math.max(startMinutes, 17 * 60);
    endMinutes = Math.max(endMinutes, 21 * 60);
  }
  const avoid = new Set(preferences.avoidWeekdays ?? []);
  return { workdays: availability.workdays.filter((day) => !avoid.has(day)), startMinutes, endMinutes };
}

/** Cut stretches longer than maxMinutes into sessions with a 30 minute break between. */
function capIntervals(intervals: Array<{ start: Date; end: Date }>, maxMinutes: number | null | undefined) {
  if (!maxMinutes) return intervals;
  const pieces: Array<{ start: Date; end: Date }> = [];
  for (const interval of intervals) {
    let cursor = interval.start.getTime();
    while (interval.end.getTime() - cursor >= MIN_BLOCK_MINUTES * 60_000) {
      const end = Math.min(cursor + maxMinutes * 60_000, interval.end.getTime());
      pieces.push({ start: new Date(cursor), end: new Date(end) });
      cursor = end + 30 * 60_000;
    }
  }
  return pieces;
}

/**
 * Book totalMinutes of focused time before the deadline. The whole amount goes in one
 * block when any free stretch is long enough (earliest first). Otherwise it uses the
 * longest free stretches, so the work is split into as few blocks as possible. Blocks are
 * at most 2 hours unless the user chose another maximum (build guide, Feature 4).
 */
export const DEFAULT_MAX_BLOCK_MINUTES = 120;

export function buildConflictFreeProposal({
  title,
  deadline,
  totalMinutes,
  availability,
  events,
  timeZone = "UTC",
  now = new Date(),
  preferences = {},
  avoid = [],
}: {
  title: string;
  deadline: Date;
  totalMinutes: number;
  availability: Availability;
  events: PlannerEvent[];
  timeZone?: string;
  now?: Date;
  preferences?: SchedulingPreferences;
  /** Slots to steer away from (the suggestion being replaced). */
  avoid?: Array<{ start: Date; end: Date }>;
}): { blocks: ProposedBlock[] } | { blocks: ProposedBlock[]; error: string } {
  const hours = applyPreferences(availability, preferences);
  if (hours.endMinutes <= hours.startMinutes) return { blocks: [], error: "Those preferences leave no hours in the day to schedule. Try loosening them." };
  if (!hours.workdays.length) return { blocks: [], error: "Those preferences leave no days to schedule on. Try loosening them." };
  let from = now;
  if (preferences.notBefore) {
    const [year, month, day] = preferences.notBefore.split("-").map(Number);
    from = new Date(Math.max(now.getTime(), zonedTimeToUtc(year, month, day, 0, 0, timeZone).getTime()));
  }
  const free = capIntervals(freeIntervals({ availability: hours, events, from, to: deadline, timeZone, extraBusy: avoid }), preferences.maxBlockMinutes ?? DEFAULT_MAX_BLOCK_MINUTES);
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
