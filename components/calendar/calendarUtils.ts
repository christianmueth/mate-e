// Shared date helpers and types for the calendar screen. All times are the browser's local time.

export type Recurrence = "NONE" | "DAILY" | "WEEKLY" | "MONTHLY";

export type CalendarTask = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  dueAt: string | null;
  estimateMinutes?: number | null;
  parentId?: string | null;
};

export type CalendarEvent = {
  id: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  timezone: string;
  recurrence: Recurrence;
  recurrenceUntil: string | null;
  reminderMinutes: number | null;
  taskId: string | null;
  projectId: string;
  task: { id: string; title: string; status: string; dueAt: string | null } | null;
  /** Check-offs per occurrence date ("YYYY-MM-DD"), for events linked to a goal. */
  outcomes?: Record<string, "done" | "missed">;
  /** All-day event (from Google Calendar): shown in the all-day row. */
  allDay?: boolean;
  /** "google" = came from Google Calendar; "mate-e" = made here and copied to Google. */
  externalSource?: string | null;
  externalUrl?: string | null;
};

export type CalendarProject = { id: string; title: string };

/** One occurrence of an event on a day (recurring events have many). */
export type Occurrence = {
  key: string;
  event: CalendarEvent;
  dateKey: string;
  start: Date;
  end: Date;
};

export type CalendarView = "day" | "week" | "month";

// Full class strings so Tailwind keeps them.
export const PROJECT_COLORS = [
  { block: "border-cyan-300 bg-cyan-100 text-cyan-950", dot: "bg-cyan-500" },
  { block: "border-violet-300 bg-violet-100 text-violet-950", dot: "bg-violet-500" },
  { block: "border-amber-300 bg-amber-100 text-amber-950", dot: "bg-amber-500" },
  { block: "border-emerald-300 bg-emerald-100 text-emerald-950", dot: "bg-emerald-500" },
  { block: "border-rose-300 bg-rose-100 text-rose-950", dot: "bg-rose-500" },
  { block: "border-sky-300 bg-sky-100 text-sky-950", dot: "bg-sky-500" },
  { block: "border-lime-300 bg-lime-100 text-lime-950", dot: "bg-lime-600" },
  { block: "border-fuchsia-300 bg-fuchsia-100 text-fuchsia-950", dot: "bg-fuchsia-500" },
] as const;

export function colorFor(projectId: string, projects: CalendarProject[]) {
  const index = projects.findIndex((project) => project.id === projectId);
  return PROJECT_COLORS[(index < 0 ? 0 : index) % PROJECT_COLORS.length];
}

export function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function startOfWeek(date: Date) {
  return addDays(startOfDay(date), -date.getDay());
}

export function toDateInput(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function toTimeInput(date: Date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function fromDateKey(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function toLocalIso(date: string, time: string) {
  return new Date(`${date}T${time}:00`).toISOString();
}

export function formatTime(value: Date | string) {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

export function formatDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function minutesBetween(start: Date, end: Date) {
  return Math.round((end.getTime() - start.getTime()) / 60_000);
}

export function getDatesForView(anchor: Date, view: CalendarView) {
  if (view === "day") return [startOfDay(anchor)];
  if (view === "week") return Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(anchor), index));
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = startOfWeek(first);
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

export function moveAnchor(date: Date, view: CalendarView, offset: number) {
  if (view === "day") return addDays(date, offset);
  if (view === "week") return addDays(date, offset * 7);
  return new Date(date.getFullYear(), date.getMonth() + offset, 1);
}

export function viewLabel(date: Date, view: CalendarView) {
  if (view === "day") return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(date);
  if (view === "week") {
    const start = startOfWeek(date);
    const end = addDays(start, 6);
    const fmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
    return `${fmt.format(start)} – ${fmt.format(end)}, ${end.getFullYear()}`;
  }
  return new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(date);
}

function matchesRecurrence(start: Date, current: Date, recurrence: Recurrence) {
  if (recurrence === "NONE") return toDateInput(start) === toDateInput(current);
  const elapsedDays = Math.round((current.getTime() - start.getTime()) / 86_400_000);
  if (elapsedDays < 0) return false;
  if (recurrence === "DAILY") return true;
  if (recurrence === "WEEKLY") return elapsedDays % 7 === 0;
  return current.getDate() === start.getDate();
}

/** Occurrences of the events on the given days, at their local time of day. */
export function expandOccurrences(events: CalendarEvent[], dates: Date[]): Occurrence[] {
  const result: Occurrence[] = [];
  for (const event of events) {
    if (event.allDay) {
      // Every day it covers; Google's end date is exclusive.
      const first = startOfDay(new Date(event.startsAt));
      const end = new Date(event.endsAt);
      for (const date of dates) {
        if (date < first || date >= end) continue;
        const dateKey = toDateInput(date);
        result.push({ key: `${event.id}-${dateKey}`, event, dateKey, start: date, end: addDays(date, 1) });
      }
      continue;
    }
    const eventStart = new Date(event.startsAt);
    const duration = new Date(event.endsAt).getTime() - eventStart.getTime();
    const firstDay = startOfDay(eventStart);
    const until = event.recurrenceUntil ? startOfDay(new Date(event.recurrenceUntil)) : null;
    for (const date of dates) {
      if (date < firstDay || (until && date > until) || !matchesRecurrence(firstDay, date, event.recurrence)) continue;
      const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), eventStart.getHours(), eventStart.getMinutes());
      const dateKey = toDateInput(date);
      result.push({ key: `${event.id}-${dateKey}`, event, dateKey, start, end: new Date(start.getTime() + duration) });
    }
  }
  return result.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Side-by-side columns for overlapping occurrences on one day. */
export function layoutDay(occurrences: Occurrence[]) {
  const placed: Array<{ occurrence: Occurrence; column: number; columns: number }> = [];
  let cluster: typeof placed = [];
  let clusterEnd = 0;
  const flush = () => {
    const columns = Math.max(1, ...cluster.map((item) => item.column + 1));
    for (const item of cluster) item.columns = columns;
    cluster = [];
  };
  for (const occurrence of [...occurrences].sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime())) {
    if (cluster.length && occurrence.start.getTime() >= clusterEnd) flush();
    const used = new Set(cluster.filter((item) => item.occurrence.end > occurrence.start).map((item) => item.column));
    let column = 0;
    while (used.has(column)) column++;
    const item = { occurrence, column, columns: 1 };
    cluster.push(item);
    placed.push(item);
    clusterEnd = Math.max(clusterEnd, occurrence.end.getTime());
  }
  flush();
  return placed;
}
