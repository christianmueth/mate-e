"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import EmailTest from "@/components/EmailTest";
import SectionIcon from "@/components/SectionIcon";
import { browserTimeZone, fetchBriefings, SCHEDULES_CHANGED_EVENT, type BriefingsPayload, type InstructionView } from "@/components/BriefingCard";

const DAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const EXAMPLES = [
  { title: "Midweek check-in", instruction: "Check which of this week's goal events are at risk of slipping and suggest what to move or drop.", time: "12:00", days: [3] },
  { title: "Evening wrap-up", instruction: "Summarize what I got done today and list what's left for tomorrow.", time: "18:00", days: [1, 2, 3, 4, 5] },
  { title: "Monday planning", instruction: "Look at this week's deadlines and suggest the three things I should focus on first.", time: "08:30", days: [1] },
];

function changed() {
  window.dispatchEvent(new Event(SCHEDULES_CHANGED_EVENT));
}

/**
 * Scheduled instructions (build guide, Feature 3): the morning briefing's settings and the
 * user's own recurring instructions ("Every Friday, summarize my progress").
 */
export default function ScheduledInstructionsCard() {
  const [payload, setPayload] = useState<BriefingsPayload | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: "", instruction: "", time: "16:00", days: [5] as number[], scope: "project" as "project" | "all", emailEnabled: true });

  const load = useCallback(async () => {
    const data = await fetchBriefings().catch(() => null);
    if (data) setPayload(data);
  }, []);

  useEffect(() => {
    void load();
    window.addEventListener(SCHEDULES_CHANGED_EVENT, load);
    return () => window.removeEventListener(SCHEDULES_CHANGED_EVENT, load);
  }, [load]);

  async function patch(item: InstructionView, body: Partial<Pick<InstructionView, "enabled" | "emailEnabled" | "time" | "days">>) {
    // Show the change right away; the reload after saving brings the new description.
    const apply = (entry: InstructionView) => (entry.id === item.id ? { ...entry, ...body } : entry);
    setPayload((current) => (current ? { ...current, briefing: apply(current.briefing), instructions: current.instructions.map(apply) } : current));
    setBusy(item.id);
    try {
      const response = await fetch(`/api/instructions/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't save that.");
      changed();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save that.");
      void load();
    } finally {
      setBusy(null);
    }
  }

  async function remove(item: InstructionView) {
    setBusy(item.id);
    const response = await fetch(`/api/instructions/${item.id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) toast.error("Couldn't remove that.");
    setBusy(null);
    changed();
  }

  async function runNow(item: InstructionView) {
    setBusy(`run:${item.id}`);
    try {
      const response = await fetch(`/api/instructions/${item.id}/run`, { method: "POST" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; skipped?: boolean; message?: string; error?: string } | null;
      if (data?.skipped) toast(data.message || "Nothing to report today.");
      else if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't run that.");
      else toast.success("Done. The result is at the top of this page.");
      changed();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't run that.");
    } finally {
      setBusy(null);
    }
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy("new");
    try {
      const response = await fetch("/api/instructions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, timeZone: browserTimeZone() }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't save that.");
      setAdding(false);
      setDraft({ title: "", instruction: "", time: "16:00", days: [5], scope: "project", emailEnabled: true });
      toast.success("Scheduled.");
      changed();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save that.");
    } finally {
      setBusy(null);
    }
  }

  if (!payload) return null;
  const { briefing, limit, emailWorks = false } = payload;
  // Autopilot has its own card and settings at the top of the Do page, so it isn't listed here.
  const instructions = payload.instructions.filter((item) => item.kind !== "autopilot");
  // The weekly review is built in, like the briefing, and doesn't count toward the limit.
  const used = instructions.filter((item) => item.kind === "custom").length;
  const atLimit = used >= limit;

  return (
    <section aria-labelledby="schedules-heading" className="ai-card rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <h2 id="schedules-heading" className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500"><SectionIcon name="schedule" />Scheduled</h2>
      <p className="mt-1 text-sm text-slate-600">Things Mate-E does on its own, on a schedule. Results show at the top of this page{emailWorks && briefing.emailEnabled ? " and by email" : ""}.</p>

      <div className="mt-4 rounded-2xl bg-slate-50/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-slate-950">Morning briefing</p>
            <p className="text-xs text-slate-600">
              {briefing.enabled ? `${briefing.description} (${briefing.timeZone.replace(/_/g, " ")})` : "Off"} · Top 3 priorities placed on your day
              {briefing.enabled && payload.briefingFrequency === "weekly" ? " · Free plan: Mondays only" : ""}
            </p>
          </div>
          <Toggle label="Morning briefing on" checked={briefing.enabled} disabled={busy === briefing.id} onChange={(value) => void patch(briefing, { enabled: value })} />
        </div>
        {briefing.enabled ? (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              Time
              <input
                type="time"
                value={briefing.time ?? "07:30"}
                min="05:00"
                max="11:59"
                step={900}
                onChange={(event) => event.target.value && void patch(briefing, { time: event.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
              />
            </label>
            <DayPicker days={briefing.days} onChange={(days) => void patch(briefing, { days })} />
            {emailWorks ? (
              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                <input type="checkbox" checked={briefing.emailEnabled} onChange={(event) => void patch(briefing, { emailEnabled: event.target.checked })} />
                Email it to me
              </label>
            ) : null}
          </div>
        ) : null}
      </div>

      {instructions.length ? (
        <ul className="mt-4 divide-y divide-slate-100">
          {instructions.map((item) => (
            <li key={item.id} className="flex flex-wrap items-start gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-medium ${item.enabled ? "text-slate-950" : "text-slate-500"}`}>{item.title}</p>
                <p className="mt-0.5 text-xs text-slate-600">{item.enabled ? item.description : "Paused"}{emailWorks && item.emailEnabled ? " · email" : ""}{item.projectId ? "" : " · all projects"}</p>
                {item.title !== item.instruction ? <p className="mt-1 text-xs text-slate-500">&ldquo;{item.instruction}&rdquo;</p> : null}
              </div>
              <div className="flex shrink-0 flex-wrap gap-1">
                <SmallButton label={busy === `run:${item.id}` ? "Running…" : "Run now"} disabled={busy === `run:${item.id}`} onClick={() => void runNow(item)} />
                <SmallButton label={item.enabled ? "Pause" : "Resume"} disabled={busy === item.id} onClick={() => void patch(item, { enabled: !item.enabled })} />
                {emailWorks ? <SmallButton label={item.emailEnabled ? "Email off" : "Email on"} disabled={busy === item.id} onClick={() => void patch(item, { emailEnabled: !item.emailEnabled })} /> : null}
                <SmallButton label="Remove" danger disabled={busy === item.id} onClick={() => void remove(item)} />
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {adding ? (
        <form onSubmit={(event) => void create(event)} className="mt-4 space-y-3 rounded-2xl border border-slate-200 p-4">
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((example) => (
              <button
                key={example.title}
                type="button"
                onClick={() => setDraft((current) => ({ ...current, title: example.title, instruction: example.instruction, time: example.time, days: example.days }))}
                className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
              >
                {example.title}
              </button>
            ))}
          </div>
          <label className="block text-xs font-medium text-slate-700" htmlFor="instruction-text">What should Mate-E do?</label>
          <textarea
            id="instruction-text"
            value={draft.instruction}
            onChange={(event) => setDraft((current) => ({ ...current, instruction: event.target.value }))}
            rows={2}
            maxLength={1000}
            placeholder="e.g. Summarize my progress toward my goals and suggest next week's focus."
            className="w-full resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
          />
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              Name
              <input
                value={draft.title}
                onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
                maxLength={80}
                placeholder="Optional"
                className="w-44 rounded-lg border border-slate-300 px-2 py-1 text-xs"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              Time
              <input type="time" value={draft.time} onChange={(event) => setDraft((current) => ({ ...current, time: event.target.value }))} className="rounded-lg border border-slate-300 px-2 py-1 text-xs" />
            </label>
            <DayPicker days={draft.days} onChange={(days) => setDraft((current) => ({ ...current, days }))} />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-1.5 text-xs text-slate-700">
              <input type="radio" name="instruction-scope" checked={draft.scope === "project"} onChange={() => setDraft((current) => ({ ...current, scope: "project" }))} />
              This project
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-700">
              <input type="radio" name="instruction-scope" checked={draft.scope === "all"} onChange={() => setDraft((current) => ({ ...current, scope: "all" }))} />
              All my projects
            </label>
            {emailWorks ? (
              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                <input type="checkbox" checked={draft.emailEnabled} onChange={(event) => setDraft((current) => ({ ...current, emailEnabled: event.target.checked }))} />
                Email results
              </label>
            ) : null}
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={() => setAdding(false)} className="text-xs font-medium text-slate-600 hover:underline">Cancel</button>
              <button
                type="submit"
                disabled={busy === "new" || draft.instruction.trim().length < 4 || !draft.days.length || !draft.time}
                className="rounded-xl bg-slate-950 px-3 py-1.5 text-xs font-medium text-white disabled:bg-slate-300"
              >
                {busy === "new" ? "Saving…" : "Schedule it"}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setAdding(true)}
            disabled={atLimit}
            className="rounded-full border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:text-slate-400"
          >
            Add a scheduled instruction
          </button>
          <span className="text-xs text-slate-500">
            {used} of {limit} used{atLimit && limit === 1 ? ". Premium allows 10." : "."} You can also ask the assistant: &ldquo;Every Friday at 4pm, summarize my week.&rdquo;
          </span>
        </div>
      )}
      {payload.canTestEmail ? <EmailTest onSent={changed} /> : null}
    </section>
  );
}

function DayPicker({ days, onChange }: { days: number[]; onChange: (days: number[]) => void }) {
  return (
    <div role="group" aria-label="Days" className="flex gap-1">
      {DAY_LABELS.map((label, day) => {
        const on = days.includes(day);
        return (
          <button
            key={day}
            type="button"
            aria-pressed={on}
            aria-label={DAY_NAMES[day]}
            onClick={() => {
              const next = on ? days.filter((value) => value !== day) : [...days, day].sort((a, b) => a - b);
              if (next.length) onChange(next);
            }}
            className={`h-7 w-7 rounded-full text-xs font-medium ${on ? "bg-slate-900 text-white" : "border border-slate-300 bg-white text-slate-600"}`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

function Toggle({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 rounded-full transition-colors ${checked ? "bg-teal-600" : "bg-slate-300"}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}

function SmallButton({ label, onClick, disabled, danger }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-full px-2.5 py-1 text-xs font-medium disabled:opacity-50 ${danger ? "text-rose-700 hover:bg-rose-50" : "text-slate-700 hover:bg-slate-100"}`}
    >
      {label}
    </button>
  );
}
