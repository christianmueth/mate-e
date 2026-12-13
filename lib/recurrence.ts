/**
 * Minimal RRULE support for recurring tasks: FREQ=DAILY|WEEKLY|MONTHLY|YEARLY,
 * INTERVAL=n, BYDAY=MO,TU,... (weekly) and COUNT/UNTIL are accepted but only
 * UNTIL limits generation (each completion creates one next instance).
 * Dates are handled in UTC; a task's time of day is preserved.
 */

export type RecurrenceRule = {
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  byDay: number[]; // 0 = Sunday ... 6 = Saturday
  until: Date | null;
};

const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

export function parseRecurrenceRule(value: string): RecurrenceRule | null {
  const parts = new Map<string, string>();
  for (const segment of value.replace(/^RRULE:/i, "").split(";")) {
    const [key, raw] = segment.split("=");
    if (!key || raw === undefined) continue;
    parts.set(key.trim().toUpperCase(), raw.trim().toUpperCase());
  }

  const freq = parts.get("FREQ");
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY" && freq !== "YEARLY") return null;

  const interval = parts.has("INTERVAL") ? Number(parts.get("INTERVAL")) : 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 366) return null;

  const byDay: number[] = [];
  if (parts.has("BYDAY")) {
    for (const code of parts.get("BYDAY")!.split(",")) {
      const index = DAY_CODES.indexOf(code.trim().slice(-2));
      if (index === -1) return null;
      if (!byDay.includes(index)) byDay.push(index);
    }
    byDay.sort((a, b) => a - b);
  }

  let until: Date | null = null;
  if (parts.has("UNTIL")) {
    const raw = parts.get("UNTIL")!;
    const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(raw);
    if (!match) return null;
    until = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3], +(match[4] ?? 23), +(match[5] ?? 59), +(match[6] ?? 59)));
  }

  return { freq, interval, byDay, until };
}

/**
 * The first occurrence strictly after `from`, stepping by the rule, that is also
 * after `notBefore` (so completing an overdue task schedules the next one in the
 * future instead of in the past). Returns null once the rule's UNTIL has passed.
 */
export function nextOccurrence(rule: RecurrenceRule, from: Date, notBefore: Date = from): Date | null {
  let candidate = new Date(from);
  for (let guard = 0; guard < 2000; guard++) {
    candidate = step(rule, candidate);
    if (rule.until && candidate > rule.until) return null;
    if (candidate > notBefore) return candidate;
  }
  return null;
}

function step(rule: RecurrenceRule, date: Date): Date {
  const next = new Date(date);
  switch (rule.freq) {
    case "DAILY":
      next.setUTCDate(next.getUTCDate() + rule.interval);
      return next;
    case "WEEKLY": {
      if (!rule.byDay.length) {
        next.setUTCDate(next.getUTCDate() + 7 * rule.interval);
        return next;
      }
      const day = date.getUTCDay();
      const laterThisWeek = rule.byDay.find((d) => d > day);
      if (laterThisWeek !== undefined) {
        next.setUTCDate(next.getUTCDate() + (laterThisWeek - day));
      } else {
        // Jump to the first listed day of the next active week.
        next.setUTCDate(next.getUTCDate() + (7 - day) + 7 * (rule.interval - 1) + rule.byDay[0]);
      }
      return next;
    }
    case "MONTHLY":
      return addMonthsClamped(date, rule.interval);
    case "YEARLY":
      return addMonthsClamped(date, 12 * rule.interval);
  }
}

function addMonthsClamped(date: Date, months: number) {
  const day = date.getUTCDate();
  const next = new Date(date);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

/**
 * When a recurring instance's period ends: the next date its rule produces after its due
 * date. Finishing before then counts as on time for a habit streak. Without a later
 * date (the rule's UNTIL has passed) the period is the day after it is due.
 */
export function periodEnd(rule: RecurrenceRule, dueAt: Date) {
  return nextOccurrence(rule, dueAt, dueAt) ?? new Date(dueAt.getTime() + 86_400_000);
}

/**
 * Habits (build guide, Feature 6) are recurring tasks with a streak: the on-time
 * completions in a row before this instance. An open instance whose period has passed
 * has broken the streak, so it shows 0.
 */
export function currentStreak(task: { recurrenceRule: string | null; dueAt: Date | null; streak: number; status: string }, now: Date) {
  if (!task.recurrenceRule || task.streak <= 0) return 0;
  if (task.status === "DONE" || !task.dueAt) return task.streak;
  const rule = parseRecurrenceRule(task.recurrenceRule);
  if (!rule) return 0;
  return now < periodEnd(rule, task.dueAt) ? task.streak : 0;
}
