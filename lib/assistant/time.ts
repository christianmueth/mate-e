/**
 * Time-zone helpers for the assistant. The model reads and writes local wall-clock
 * times ("2026-12-18T17:00") in the user's zone; the database stores UTC.
 */

export function safeTimeZone(value: unknown): string {
  if (typeof value === "string" && value) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value });
      return value;
    } catch {
      // fall through
    }
  }
  return "UTC";
}

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    second: Number(get("second")),
    weekday: get("weekday"),
  };
}

/** Minutes the zone is ahead of UTC at this instant (e.g. -360 for Chicago in winter). */
export function zoneOffsetMinutes(date: Date, timeZone: string) {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000);
}

/** The UTC instant for a wall-clock time in the zone (handles DST by re-checking). */
export function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let instant = new Date(guess - zoneOffsetMinutes(new Date(guess), timeZone) * 60_000);
  const corrected = new Date(guess - zoneOffsetMinutes(instant, timeZone) * 60_000);
  if (corrected.getTime() !== instant.getTime()) instant = corrected;
  return instant;
}

/** "2026-12-18T17:00" wall-clock in the zone. */
export function formatLocal(date: Date, timeZone: string) {
  const p = zonedParts(date, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** "Saturday, 2026-12-12 21:30" for the system prompt. */
export function describeNow(now: Date, timeZone: string) {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(now);
  return `${weekday}, ${formatLocal(now, timeZone).replace("T", " ")}`;
}

/**
 * Parse a date or date-time from the model or a user. An explicit offset/Z is used as
 * given; a local wall-clock value is read in the user's zone; a bare date gets
 * `defaultHour` local time. Returns null if unparseable.
 */
export function parseLocalDateTime(value: unknown, timeZone: string, defaultHour = 17): Date | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.trim();
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(text)) {
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/.exec(text);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match;
  return zonedTimeToUtc(Number(y), Number(mo), Number(d), h ? Number(h) : defaultHour, mi ? Number(mi) : 0, timeZone);
}

/** Local calendar date parts and weekday (0 = Sunday) for slot finding. */
export function localDay(date: Date, timeZone: string) {
  const p = zonedParts(date, timeZone);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { year: p.year, month: p.month, day: p.day, weekday, minutes: p.hour * 60 + p.minute };
}
