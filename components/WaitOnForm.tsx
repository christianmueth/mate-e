"use client";

import { useState } from "react";
import { toast } from "sonner";

export const FOLLOW_UPS_CHANGED_EVENT = "mate-e:follow-ups-changed";

/** Tasks whose wording suggests waiting for an answer ("Send proposal", "Email supplier"). */
export const FOLLOW_UP_HINT = /^(send|email|e-mail|ask|request|submit|reach out|contact|message|text|pitch|apply|propose|invite|follow up|call|quote|share|chase|introduce)\b/i;

const WAITS = [
  { label: "Tomorrow", days: 1 },
  { label: "3 days", days: 3 },
  { label: "1 week", days: 7 },
  { label: "2 weeks", days: 14 },
];

/**
 * "Waiting on someone": who, how to reach them, and how long to wait before a nudge. A goal can
 * wait on several people; `already` lists the ones it waits on now.
 */
export default function WaitOnForm({ taskId, taskTitle, already = [], onDone, onCancel }: { taskId: string; taskTitle: string; already?: string[]; onDone?: () => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [days, setDays] = useState<number | "custom">(3);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const [saving, setSaving] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const waitUntil = days === "custom" && date ? new Date(`${date}T${time || "09:00"}`).toISOString() : undefined;
      const response = await fetch("/api/follow-ups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId, contactName: name, contactEmail: email || undefined, ...(waitUntil ? { waitUntil } : { waitDays: days }) }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; followUp?: { waitUntil: string } } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't save that.");
      const when = data.followUp ? new Date(data.followUp.waitUntil).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
      toast.success(`Waiting on ${name.trim()}. Mate-E will bring it back${when ? ` ${when}` : ""}.`);
      window.dispatchEvent(new Event(FOLLOW_UPS_CHANGED_EVENT));
      onDone?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save that.");
    } finally {
      setSaving(false);
    }
  }

  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return (
    <form onSubmit={(event) => void save(event)} className="mt-2 space-y-2 rounded-2xl border border-amber-200 bg-amber-50/60 p-3" aria-label={`Waiting on someone for ${taskTitle}`}>
      <p className="text-xs font-medium text-amber-950">
        {already.length ? <>Who else are you waiting on for &ldquo;{taskTitle}&rdquo;?</> : <>Waiting on someone for &ldquo;{taskTitle}&rdquo;?</>}
      </p>
      {already.length ? <p className="text-xs text-amber-900/80">Already waiting on {already.join(", ")}.</p> : null}
      <div className="flex flex-wrap gap-2">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Who? e.g. Dana at GreenEarth"
          aria-label="Who are you waiting on"
          maxLength={120}
          autoFocus
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
        />
        <input
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Email, to hear when they reply"
          aria-label="Their email (optional)"
          type="email"
          maxLength={200}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-slate-700">Follow up in</span>
        {WAITS.map((wait) => (
          <button
            key={wait.days}
            type="button"
            aria-pressed={days === wait.days}
            onClick={() => setDays(wait.days)}
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${days === wait.days ? "bg-slate-900 text-white" : "border border-slate-300 bg-white text-slate-700"}`}
          >
            {wait.label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={days === "custom"}
          onClick={() => setDays("custom")}
          className={`rounded-full px-2.5 py-1 text-xs font-medium ${days === "custom" ? "bg-slate-900 text-white" : "border border-slate-300 bg-white text-slate-700"}`}
        >
          Pick a date &amp; time
        </button>
        {days === "custom" ? (
          <>
            <input type="date" min={today} value={date} onChange={(event) => setDate(event.target.value)} aria-label="Follow-up date" className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs" />
            <input type="time" value={time} onChange={(event) => setTime(event.target.value)} aria-label="Follow-up time" className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs" />
          </>
        ) : null}
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={onCancel} className="text-xs font-medium text-slate-600 hover:underline">Not now</button>
          <button
            type="submit"
            disabled={saving || !name.trim() || (days === "custom" && !date)}
            className="rounded-lg bg-slate-950 px-3 py-1.5 text-xs font-medium text-white disabled:bg-slate-300"
          >
            {saving ? "Saving…" : "Remind me"}
          </button>
        </div>
      </div>
    </form>
  );
}
