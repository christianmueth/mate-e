"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import ContactInput from "@/components/ContactInput";

export const FOLLOW_UPS_CHANGED_EVENT = "mate-e:follow-ups-changed";

/** Tasks whose wording suggests waiting for an answer ("Send proposal", "Email supplier"). */
export const FOLLOW_UP_HINT = /^(send|email|e-mail|ask|request|submit|reach out|contact|message|text|pitch|apply|propose|invite|follow up|call|quote|share|chase|introduce)\b/i;

const WAITS = [
  { label: "Tomorrow", days: 1 },
  { label: "3 days", days: 3 },
  { label: "1 week", days: 7 },
  { label: "2 weeks", days: 14 },
];

const NEW_GOAL = "";

/**
 * "Waiting on someone": who, how to reach them, and how long to wait before a nudge. Name and
 * email suggest people from Gmail and Mate-E; picking one fills both. From a goal, it's for that
 * goal (a goal can wait on several people; `already` lists them). Without one (the Email card),
 * the user picks a goal or gets a new "Hear back from …" goal, optionally saying what about.
 */
export default function WaitOnForm({ taskId, taskTitle, already = [], onDone, onCancel }: { taskId?: string; taskTitle?: string; already?: string[]; onDone?: () => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [goals, setGoals] = useState<Array<{ id: string; title: string }>>([]);
  const [goalId, setGoalId] = useState(NEW_GOAL);
  const [about, setAbout] = useState("");
  const [days, setDays] = useState<number | "custom">(3);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const [saving, setSaving] = useState(false);

  // Standalone: open goals of the current project to attach it to.
  useEffect(() => {
    if (taskId) return;
    let live = true;
    void fetch("/api/goals", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { ok?: boolean; goals?: Array<{ id: string; title: string; status: string }> } | null) => {
        if (live && data?.ok) setGoals((data.goals ?? []).filter((goal) => goal.status !== "DONE").map((goal) => ({ id: goal.id, title: goal.title })));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [taskId]);

  function picked(contact: { email: string; name: string | null }) {
    setEmail(contact.email);
    if (contact.name) setName(contact.name);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const waitUntil = days === "custom" && date ? new Date(`${date}T${time || "09:00"}`).toISOString() : undefined;
      const response = await fetch("/api/follow-ups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(taskId ? { taskId } : goalId ? { taskId: goalId } : { newGoal: true, about }),
          contactName: name,
          contactEmail: email || undefined,
          ...(waitUntil ? { waitUntil } : { waitDays: days }),
        }),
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
    <form onSubmit={(event) => void save(event)} className="mt-2 space-y-2 rounded-2xl border border-amber-200 bg-amber-50/60 p-3" aria-label={taskTitle ? `Waiting on someone for ${taskTitle}` : "Waiting on someone"}>
      <p className="text-xs font-medium text-amber-950">
        {!taskTitle ? <>Who are you waiting on?</> : already.length ? <>Who else are you waiting on for &ldquo;{taskTitle}&rdquo;?</> : <>Waiting on someone for &ldquo;{taskTitle}&rdquo;?</>}
      </p>
      {already.length ? <p className="text-xs text-amber-900/80">Already waiting on {already.join(", ")}.</p> : null}
      <div className="grid gap-2 sm:grid-cols-2">
        <ContactInput
          kind="name"
          value={name}
          onChange={setName}
          onPick={picked}
          placeholder="Who? e.g. Dana at GreenEarth"
          ariaLabel="Who are you waiting on"
          autoFocus
          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
        />
        <ContactInput
          value={email}
          onChange={setEmail}
          onPick={picked}
          placeholder="Email, to hear when they reply"
          ariaLabel="Their email (optional)"
          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
        />
      </div>
      {!taskId ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <select value={goalId} onChange={(event) => setGoalId(event.target.value)} aria-label="For goal" className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
            <option value={NEW_GOAL}>New goal: Hear back from {name.trim() || "them"}</option>
            {goals.map((goal) => (
              <option key={goal.id} value={goal.id}>For: {goal.title}</option>
            ))}
          </select>
          {goalId === NEW_GOAL ? (
            <input
              value={about}
              onChange={(event) => setAbout(event.target.value)}
              placeholder="About what? (optional)"
              aria-label="About what"
              maxLength={120}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
          ) : null}
        </div>
      ) : null}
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
