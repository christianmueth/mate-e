import { zonedTimeToUtc } from "@/lib/assistant/time";

/**
 * Goals are worked on through calendar events (a project's goals are its PlanTask rows;
 * an event's taskId is its goal). Each occurrence of a goal's event is checked off as done
 * or missed; progress is done occurrences over planned ones. Outcomes are keyed by the
 * occurrence's local date, "YYYY-MM-DD", in the event's time zone (the calendar uses the
 * same date for each occurrence it shows).
 */

export type Outcome = "done" | "missed";
export type Outcomes = Record<string, Outcome>;

export type GoalEvent = {
  id: string;
  title: string;
  taskId: string | null;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  recurrence: string;
  recurrenceUntil: Date | null;
  outcomes: unknown;
  allDay?: boolean;
};

export type Occurrence = { eventId: string; title: string; date: string; start: Date; end: Date; outcome: Outcome | null };

const DAY_MS = 86_400_000;
/** Upcoming occurrences of a repeating event counted as planned, when it has no end date. */
const OPEN_ENDED_LOOKAHEAD_DAYS = 7;
const MAX_OCCURRENCES = 400;

export function readOutcomes(value: unknown): Outcomes {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const outcomes: Outcomes = {};
  for (const [key, outcome] of Object.entries(value as Record<string, unknown>)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(key) && (outcome === "done" || outcome === "missed")) outcomes[key] = outcome;
  }
  return outcomes;
}

function localParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
}

const pad = (value: number) => String(value).padStart(2, "0");
const dateKey = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;

/** The occurrence date key of a moment in the event's zone. */
export function occurrenceDate(date: Date, timeZone: string) {
  const p = localParts(date, timeZone);
  return dateKey(p.year, p.month, p.day);
}

/**
 * Occurrences of an event that start up to `until`, in its time zone and at its local
 * time of day (daily, weekly, or monthly on the same day of the month).
 */
export function occurrencesOf(event: GoalEvent, until: Date): Occurrence[] {
  const outcomes = readOutcomes(event.outcomes);
  const zone = event.timezone || "UTC";
  const duration = event.endsAt.getTime() - event.startsAt.getTime();
  const first = localParts(event.startsAt, zone);
  const make = (year: number, month: number, day: number): Occurrence => {
    const start = event.recurrence === "NONE" ? event.startsAt : zonedTimeToUtc(year, month, day, first.hour, first.minute, zone);
    const date = dateKey(year, month, day);
    return { eventId: event.id, title: event.title, date, start, end: new Date(start.getTime() + duration), outcome: outcomes[date] ?? null };
  };
  if (event.recurrence === "NONE") return event.startsAt <= until ? [make(first.year, first.month, first.day)] : [];

  const lastDay = event.recurrenceUntil ? occurrenceDate(event.recurrenceUntil, zone) : null;
  const result: Occurrence[] = [];
  for (let index = 0; result.length < MAX_OCCURRENCES; index++) {
    let year = first.year, month = first.month, day = first.day;
    if (event.recurrence === "MONTHLY") {
      const total = first.month - 1 + index;
      year = first.year + Math.floor(total / 12);
      month = (total % 12) + 1;
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      if (first.day > daysInMonth) continue; // no such day this month
    } else {
      const step = event.recurrence === "WEEKLY" ? 7 : 1;
      const shifted = new Date(Date.UTC(first.year, first.month - 1, first.day + index * step));
      year = shifted.getUTCFullYear();
      month = shifted.getUTCMonth() + 1;
      day = shifted.getUTCDate();
    }
    if (lastDay && dateKey(year, month, day) > lastDay) break;
    const occurrence = make(year, month, day);
    if (occurrence.start > until) break;
    result.push(occurrence);
  }
  return result;
}

export type GoalProgress = {
  /** Occurrences planned: everything so far plus what is booked ahead. */
  planned: number;
  done: number;
  missed: number;
  /** Ended and not checked off yet. */
  unchecked: number;
  upcoming: number;
  /** done / planned, or null with nothing planned. */
  share: number | null;
  next: { eventId: string; title: string; start: string; end: string } | null;
  doneThisWeek: number;
  /** Habit streak: the most consecutive recent done occurrences of one repeating event. */
  streak: number;
};

/**
 * Progress of one goal from its events. Planned counts every occurrence that has ended,
 * every upcoming one-off event, and upcoming occurrences of repeating events up to their
 * end date (or the next week, when they repeat with no end).
 */
export function goalProgress(events: GoalEvent[], now: Date): GoalProgress {
  let done = 0, missed = 0, unchecked = 0, upcoming = 0, doneThisWeek = 0;
  let next: GoalProgress["next"] = null;
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
  for (const event of events) {
    if (event.allDay) continue;
    const horizon = event.recurrence === "NONE"
      ? event.startsAt
      : event.recurrenceUntil
        ? new Date(event.recurrenceUntil.getTime() + DAY_MS)
        : new Date(now.getTime() + OPEN_ENDED_LOOKAHEAD_DAYS * DAY_MS);
    for (const occurrence of occurrencesOf(event, new Date(Math.max(horizon.getTime(), now.getTime())))) {
      if (occurrence.outcome === "done") {
        done++;
        if (occurrence.end > weekAgo && occurrence.start <= now) doneThisWeek++;
      } else if (occurrence.outcome === "missed") missed++;
      else if (occurrence.end <= now) unchecked++;
      else {
        upcoming++;
        if (!next || occurrence.start.getTime() < new Date(next.start).getTime()) {
          next = { eventId: occurrence.eventId, title: occurrence.title, start: occurrence.start.toISOString(), end: occurrence.end.toISOString() };
        }
      }
    }
  }
  const planned = done + missed + unchecked + upcoming;
  const streak = Math.max(0, ...events.filter((event) => event.recurrence !== "NONE" && !event.allDay).map((event) => habitStreak(event, now)));
  return { planned, done, missed, unchecked, upcoming, share: planned ? done / planned : null, next, doneThisWeek, streak };
}

/**
 * Consecutive done occurrences of a repeating event, newest first (build guide, Feature 6:
 * a habit is something recurring with a streak). The latest occurrence may still be
 * unchecked for a day without breaking the streak.
 */
export function habitStreak(event: GoalEvent, now: Date) {
  const ended = occurrencesOf(event, now).filter((occurrence) => occurrence.end <= now).reverse();
  let streak = 0;
  for (const [index, occurrence] of ended.entries()) {
    if (occurrence.outcome === "done") streak++;
    else if (index === 0 && !occurrence.outcome && now.getTime() - occurrence.end.getTime() < DAY_MS) continue;
    else break;
  }
  return streak;
}

/** Ended occurrences not yet checked off, newest first, within `days`. */
export function uncheckedOccurrences(events: GoalEvent[], now: Date, days = 14) {
  const since = new Date(now.getTime() - days * DAY_MS);
  const result: Array<Occurrence & { taskId: string | null }> = [];
  for (const event of events) {
    if (event.allDay || (event.recurrence === "NONE" && event.endsAt < since)) continue;
    for (const occurrence of occurrencesOf(event, now)) {
      if (occurrence.outcome || occurrence.end > now || occurrence.end < since) continue;
      result.push({ ...occurrence, taskId: event.taskId });
    }
  }
  return result.sort((a, b) => b.start.getTime() - a.start.getTime());
}

/** "3 of 5 events done" */
export function describeGoalProgress(progress: GoalProgress) {
  if (!progress.planned) return "no events planned";
  return `${progress.done} of ${progress.planned} event${progress.planned === 1 ? "" : "s"} done`;
}
