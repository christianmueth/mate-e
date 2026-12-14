"use client";

/** What a new or moved event overlaps, with two free alternatives and "Save anyway". */
export type ConflictReport = {
  conflicts: Array<{ id: string; title: string; start: string; end: string }>;
  alternatives: Array<{ start: string; end: string }>;
};

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export default function ConflictNotice({ report, busy, onPick, onSaveAnyway }: {
  report: ConflictReport;
  busy?: boolean;
  onPick: (slot: { start: string; end: string }) => void;
  onSaveAnyway: () => void;
}) {
  return (
    <div role="alert" className="grid gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
      <p>
        Overlaps {report.conflicts.map((item, index) => (
          <span key={item.id}>{index ? ", " : ""}<span className="font-medium">{item.title}</span> ({time(item.start)}–{time(item.end)})</span>
        ))}.
        {report.alternatives.length ? " Free instead:" : " No free time found nearby."}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {report.alternatives.map((slot) => (
          <button key={slot.start} type="button" disabled={busy} onClick={() => onPick(slot)} className="rounded-full bg-amber-900 px-3 py-1 text-xs font-medium text-white disabled:opacity-60">
            {day(slot.start)}, {time(slot.start)}–{time(slot.end)}
          </button>
        ))}
        <button type="button" disabled={busy} onClick={onSaveAnyway} className="rounded-full border border-amber-300 bg-white px-3 py-1 text-xs font-medium text-amber-900 disabled:opacity-60">
          Save anyway
        </button>
      </div>
    </div>
  );
}
