import { localDay, zonedTimeToUtc } from "@/lib/assistant/time";

/**
 * Schedules for scheduled instructions. Stored as a five-field cron string evaluated in
 * the instruction's time zone, limited to the shape people actually ask for: one time of
 * day on some weekdays ("30 7 * * 1-5" = weekdays at 7:30).
 */

export type SimpleSchedule = { hour: number; minute: number; days: number[] };

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function parseDayField(field: string): number[] | null {
  if (field === "*") return [...ALL_DAYS];
  const days = new Set<number>();
  for (const part of field.split(",")) {
    const range = /^(\d)(?:-(\d))?$/.exec(part.trim());
    if (!range) return null;
    const start = Number(range[1]) % 7;
    const end = range[2] === undefined ? start : Number(range[2]) % 7;
    if (Number(range[1]) > 7 || Number(range[2] ?? 0) > 7) return null;
    if (end < start) return null;
    for (let day = start; day <= end; day++) days.add(day);
    if (range[2] === "7") days.add(0);
  }
  return days.size ? [...days].sort((a, b) => a - b) : null;
}

export function parseSchedule(cron: string): SimpleSchedule | null {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;
  if (dayOfMonth !== "*" || month !== "*") return null;
  if (!/^\d{1,2}$/.test(minute) || !/^\d{1,2}$/.test(hour)) return null;
  const m = Number(minute);
  const h = Number(hour);
  if (m > 59 || h > 23) return null;
  const days = parseDayField(dayOfWeek);
  return days ? { hour: h, minute: m, days } : null;
}

export function formatSchedule(schedule: SimpleSchedule) {
  const days = [...new Set(schedule.days)].sort((a, b) => a - b);
  const dayField = days.length === 7 || !days.length ? "*" : days.join(",");
  return `${schedule.minute} ${schedule.hour} * * ${dayField}`;
}

export function formatTimeOfDay(hour: number, minute: number) {
  const suffix = hour < 12 ? "AM" : "PM";
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}:${String(minute).padStart(2, "0")} ${suffix}`;
}

/** "Every weekday at 7:30 AM", "Fridays at 4:00 PM", "Mondays and Thursdays at 9:00 AM". */
export function describeSchedule(schedule: SimpleSchedule) {
  const time = formatTimeOfDay(schedule.hour, schedule.minute);
  const days = [...new Set(schedule.days)].sort((a, b) => a - b);
  if (days.length === 7) return `Every day at ${time}`;
  if (days.join(",") === "1,2,3,4,5") return `Every weekday at ${time}`;
  if (days.join(",") === "0,6") return `Weekends at ${time}`;
  const names = days.map((day) => `${DAY_NAMES[day]}s`);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  return `${list} at ${time}`;
}

/** The first run strictly after `after`, in the schedule's time zone. */
export function nextRunAt(cron: string, timeZone: string, after: Date): Date | null {
  const schedule = parseSchedule(cron);
  if (!schedule) return null;
  // Step through local calendar dates (not 24-hour jumps, which skip a day across DST).
  const start = localDay(after, timeZone);
  for (let offset = 0; offset <= 8; offset++) {
    const date = new Date(Date.UTC(start.year, start.month - 1, start.day + offset));
    if (!schedule.days.includes(date.getUTCDay())) continue;
    const candidate = zonedTimeToUtc(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), schedule.hour, schedule.minute, timeZone);
    if (candidate.getTime() > after.getTime()) return candidate;
  }
  return null;
}

/** "HH:MM" → hour and minute, or null. */
export function parseTimeOfDay(value: unknown) {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour <= 23 && minute <= 59 ? { hour, minute } : null;
}

/** Whether a wall-clock moment is a reasonable time to email someone (not at night). */
export function isDaytime(date: Date, timeZone: string) {
  const minutes = localDay(date, timeZone).minutes;
  return minutes >= 6 * 60 && minutes < 22 * 60;
}

export function parseDays(value: unknown) {
  if (!Array.isArray(value)) return null;
  const days = [...new Set(value.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))];
  return days.length ? days.sort((a, b) => a - b) : null;
}
