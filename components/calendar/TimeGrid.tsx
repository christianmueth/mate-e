"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  colorFor,
  formatTime,
  layoutDay,
  minutesBetween,
  toDateInput,
  type CalendarProject,
  type Occurrence,
} from "@/components/calendar/calendarUtils";

const HOUR_PX = 52;

/**
 * Hour-by-hour grid for one day (day view) or seven (week view). Events sit at their
 * real time and length; overlapping events share the width side by side.
 */
export default function TimeGrid({
  dates,
  occurrences: allOccurrences,
  projects,
  highlightTaskId,
  onSelect,
  onCreate,
  onOpenDay,
}: {
  dates: Date[];
  occurrences: Occurrence[];
  projects: CalendarProject[];
  highlightTaskId?: string | null;
  onSelect: (occurrence: Occurrence) => void;
  onCreate: (dateKey: string, time: string) => void;
  onOpenDay?: (dateKey: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // All-day events sit in their own row above the hours.
  const occurrences = useMemo(() => allOccurrences.filter((occurrence) => !occurrence.event.allDay), [allOccurrences]);
  const allDayByDay = useMemo(() => {
    const map = new Map<string, Occurrence[]>();
    for (const occurrence of allOccurrences) if (occurrence.event.allDay) map.set(occurrence.dateKey, [...(map.get(occurrence.dateKey) ?? []), occurrence]);
    return map;
  }, [allOccurrences]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Show 7am–9pm, stretched to fit anything earlier or later.
  const { startHour, endHour } = useMemo(() => {
    let start = 7;
    let end = 21;
    for (const occurrence of occurrences) {
      start = Math.min(start, occurrence.start.getHours());
      const endsNextDay = toDateInput(occurrence.end) !== occurrence.dateKey;
      end = Math.max(end, endsNextDay ? 24 : Math.ceil(occurrence.end.getHours() + occurrence.end.getMinutes() / 60));
    }
    return { startHour: start, endHour: Math.min(24, end) };
  }, [occurrences]);

  const byDay = useMemo(() => {
    const map = new Map<string, Occurrence[]>();
    for (const occurrence of occurrences) map.set(occurrence.dateKey, [...(map.get(occurrence.dateKey) ?? []), occurrence]);
    return map;
  }, [occurrences]);

  // Open scrolled to 8am or the first event, whichever is earlier.
  useEffect(() => {
    const first = occurrences.length ? Math.min(...occurrences.map((occurrence) => occurrence.start.getHours())) : 8;
    const target = Math.max(0, Math.min(first, 8) - startHour) * HOUR_PX;
    if (scrollRef.current) scrollRef.current.scrollTop = target;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the visible days change
  }, [dates.map(toDateInput).join()]);

  const hours = Array.from({ length: endHour - startHour }, (_, index) => startHour + index);
  const todayKey = toDateInput(now);
  const multi = dates.length > 1;

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200">
      {multi ? (
        <div className="grid border-b border-slate-200 bg-slate-50" style={{ gridTemplateColumns: `3.5rem repeat(${dates.length}, minmax(0, 1fr))` }}>
          <div />
          {dates.map((date) => {
            const key = toDateInput(date);
            const isToday = key === todayKey;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onOpenDay?.(key)}
                title="Open this day"
                className={`border-l border-slate-200 px-1 py-2 text-center text-xs font-semibold hover:bg-cyan-50 ${isToday ? "text-cyan-800" : "text-slate-700"}`}
              >
                <span className="block uppercase tracking-wide">{new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(date)}</span>
                <span className={`mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-sm ${isToday ? "bg-cyan-600 text-white" : ""}`}>{date.getDate()}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {allDayByDay.size ? (
        <div className="grid border-b border-slate-200 bg-white" style={{ gridTemplateColumns: `3.5rem repeat(${dates.length}, minmax(0, 1fr))` }}>
          <div className="flex items-center justify-end pr-2 text-[10px] font-medium uppercase tracking-wide text-slate-400">All day</div>
          {dates.map((date) => {
            const key = toDateInput(date);
            return (
              <div key={key} className="min-w-0 space-y-0.5 border-l border-slate-200 p-1">
                {(allDayByDay.get(key) ?? []).map((occurrence) => (
                  <button
                    key={occurrence.key}
                    type="button"
                    onClick={() => onSelect(occurrence)}
                    title={`${occurrence.event.title} · all day`}
                    className={`block w-full truncate rounded-md border px-1.5 py-0.5 text-left text-[11px] font-medium ${colorFor(occurrence.event.projectId, projects).block}`}
                  >
                    {occurrence.event.title}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      ) : null}

      <div ref={scrollRef} className="max-h-[640px] overflow-y-auto">
        <div className="relative grid" style={{ gridTemplateColumns: `3.5rem repeat(${dates.length}, minmax(0, 1fr))`, height: hours.length * HOUR_PX }}>
          <div className="relative">
            {hours.map((hour, index) => (
              <span key={hour} className="absolute right-2 -translate-y-1/2 text-[11px] text-slate-400" style={{ top: index * HOUR_PX }}>
                {index === 0 ? "" : new Intl.DateTimeFormat(undefined, { hour: "numeric" }).format(new Date(2000, 0, 1, hour))}
              </span>
            ))}
          </div>

          {dates.map((date) => {
            const key = toDateInput(date);
            const items = layoutDay(byDay.get(key) ?? []);
            const isToday = key === todayKey;
            const nowTop = ((now.getHours() - startHour) * 60 + now.getMinutes()) / 60 * HOUR_PX;
            return (
              <div key={key} className={`relative border-l border-slate-200 ${isToday ? "bg-cyan-50/30" : ""}`}>
                {hours.map((hour, index) => (
                  <button
                    key={hour}
                    type="button"
                    aria-label={`Add event at ${hour}:00`}
                    onClick={() => onCreate(key, `${String(hour).padStart(2, "0")}:00`)}
                    className="absolute inset-x-0 border-t border-slate-100 hover:bg-cyan-50/70"
                    style={{ top: index * HOUR_PX, height: HOUR_PX }}
                  />
                ))}
                {items.map(({ occurrence, column, columns }) => {
                  const dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate(), startHour);
                  const dayEnd = new Date(date.getFullYear(), date.getMonth(), date.getDate(), endHour);
                  const top = Math.max(0, minutesBetween(dayStart, occurrence.start)) / 60 * HOUR_PX;
                  const visibleEnd = occurrence.end < dayEnd ? occurrence.end : dayEnd;
                  const height = Math.max(20, minutesBetween(occurrence.start < dayStart ? dayStart : occurrence.start, visibleEnd) / 60 * HOUR_PX - 2);
                  const color = colorFor(occurrence.event.projectId, projects);
                  const dimmed = highlightTaskId && occurrence.event.taskId !== highlightTaskId;
                  const short = height < 40;
                  return (
                    <button
                      key={occurrence.key}
                      type="button"
                      onClick={() => onSelect(occurrence)}
                      className={`absolute overflow-hidden rounded-lg border px-1.5 py-1 text-left text-xs shadow-sm transition hover:z-10 hover:shadow-md ${color.block} ${dimmed ? "opacity-35" : ""}`}
                      style={{ top, height, left: `calc(${(column / columns) * 100}% + 2px)`, width: `calc(${100 / columns}% - 4px)` }}
                      title={`${occurrence.event.title} · ${formatTime(occurrence.start)}–${formatTime(occurrence.end)}`}
                    >
                      <span className={`block truncate font-semibold ${short ? "inline" : ""}`}>{occurrence.event.outcomes?.[occurrence.dateKey] === "done" ? <span aria-label="Done">✓ </span> : null}{occurrence.event.title}</span>
                      <span className={`${short ? "ml-1 inline" : "block"} truncate opacity-75`}>
                        {formatTime(occurrence.start)}–{formatTime(occurrence.end)}
                      </span>
                      {!short && occurrence.event.task ? <span className="block truncate opacity-75">Goal: {occurrence.event.task.title}</span> : null}
                    </button>
                  );
                })}
                {isToday && nowTop >= 0 && nowTop <= hours.length * HOUR_PX ? (
                  <div className="pointer-events-none absolute inset-x-0 z-20 flex items-center" style={{ top: nowTop }}>
                    <span className="-ml-1 h-2 w-2 rounded-full bg-rose-500" />
                    <span className="h-px flex-1 bg-rose-500" />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
