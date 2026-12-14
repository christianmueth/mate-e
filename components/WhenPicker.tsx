"use client";

import { useState } from "react";

/** A local "YYYY-MM-DDTHH:MM" for <input type="datetime-local">. */
export function localInputValue(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function at(daysAhead: number, hour: number, from = new Date()) {
  const date = new Date(from);
  date.setDate(date.getDate() + daysAhead);
  date.setHours(hour, 0, 0, 0);
  return date;
}

function nextWeekday(weekday: number, hour: number, from = new Date()) {
  const days = (weekday - from.getDay() + 7) % 7 || 7;
  return at(days, hour, from);
}

/** Quick choices: later today (when there's time left), tomorrow morning, Monday morning, next week. */
export function whenPresets(now = new Date()) {
  const presets: Array<{ label: string; date: Date }> = [];
  const laterToday = new Date(now.getTime() + 3 * 3_600_000);
  laterToday.setMinutes(0, 0, 0);
  if (laterToday.getDate() === now.getDate() && laterToday.getHours() <= 20) {
    presets.push({ label: `Today ${laterToday.toLocaleTimeString(undefined, { hour: "numeric" })}`, date: laterToday });
  }
  presets.push({ label: "Tomorrow 9 AM", date: at(1, 9, now) });
  if (now.getDay() !== 0) presets.push({ label: "Monday 9 AM", date: nextWeekday(1, 9, now) });
  presets.push({ label: "In a week", date: at(7, 9, now) });
  return presets;
}

export function formatWhen(iso: string | Date) {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return date.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * Pick a moment: preset buttons plus an exact date and time. Calls onPick with the chosen
 * Date; the caller decides what it means (remind me, send at).
 */
export default function WhenPicker({ label, confirmLabel, busy, onPick, onCancel }: { label: string; confirmLabel: string; busy?: boolean; onPick: (date: Date) => void; onCancel: () => void }) {
  const [custom, setCustom] = useState(() => localInputValue(at(1, 9)));
  const min = localInputValue(new Date());
  const customDate = custom ? new Date(custom) : null;
  const customValid = Boolean(customDate && !Number.isNaN(customDate.getTime()) && customDate.getTime() > Date.now());
  return (
    <div className="mt-2 rounded-2xl border border-slate-200 bg-white p-3" role="group" aria-label={label}>
      <p className="text-xs font-medium text-slate-700">{label}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {whenPresets().map((preset) => (
          <button
            key={preset.label}
            type="button"
            disabled={busy}
            onClick={() => onPick(preset.date)}
            className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
          >
            {preset.label}
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          type="datetime-local"
          value={custom}
          min={min}
          onChange={(event) => setCustom(event.target.value)}
          aria-label="Date and time"
          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
        />
        <button
          type="button"
          disabled={busy || !customValid}
          onClick={() => customDate && onPick(customDate)}
          className="rounded-full bg-slate-950 px-3 py-1 text-xs font-medium text-white disabled:bg-slate-300"
        >
          {busy ? "Saving…" : confirmLabel}
        </button>
        <button type="button" onClick={onCancel} className="text-xs font-medium text-slate-600 hover:underline">Cancel</button>
      </div>
    </div>
  );
}
