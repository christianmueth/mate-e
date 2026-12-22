"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { browserTimeZone, SCHEDULES_CHANGED_EVENT } from "@/components/BriefingCard";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import { FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";

type GoalStatus = "on_track" | "at_risk" | "blocked" | "stalled";
type AutoKind = "reschedule" | "book_time" | "new_date";

type Goal = {
  id: string;
  title: string;
  projectTitle: string;
  status: GoalStatus;
  forecast: string;
  share: number | null;
  done: number;
  planned: number;
  doneThisWeek: number;
  doneLastWeek: number;
  bottleneck: { kind: string; text: string } | null;
};

type Step = { id: string; goalId: string; kind: string; problem: string; title: string; detail: string | null; status: string; auto: boolean; canUndo: boolean; followUpId: string | null; resolvedAt: string | null };

type View = {
  goals: Goal[];
  proposed: Step[];
  applied: Step[];
  notes: string[];
  settings: { auto: Record<AutoKind, boolean>; demoted: AutoKind[] };
  instruction: { id: string; enabled: boolean; lastRunAt: string | null; nextRunAt: string | null } | null;
};

const STATUS: Record<GoalStatus, { label: string; dot: string; text: string }> = {
  blocked: { label: "Blocked", dot: "bg-rose-500", text: "text-rose-800" },
  at_risk: { label: "At risk", dot: "bg-amber-500", text: "text-amber-800" },
  stalled: { label: "Stalled", dot: "bg-slate-400", text: "text-slate-700" },
  on_track: { label: "On track", dot: "bg-emerald-500", text: "text-emerald-800" },
};

const PERMISSIONS: Array<{ kind: AutoKind; label: string }> = [
  { kind: "reschedule", label: "Move a missed session to the next free time" },
  { kind: "book_time", label: "Book time for a goal with nothing on the calendar" },
  { kind: "new_date", label: "Push back a target date that has passed" },
];

const GOALS_SHOWN = 4;

function since(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

function changed() {
  window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
  window.dispatchEvent(new Event(FOLLOW_UPS_CHANGED_EVENT));
}

/**
 * Autopilot on the Do page: how each goal is really doing, what is holding it back, the fixes
 * waiting for the user's OK, what Autopilot already did (with Undo), what it has learned, and
 * which fixes it may make without asking.
 */
export default function AutopilotCard() {
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [allGoals, setAllGoals] = useState(false);

  const load = useCallback(async () => {
    const data = (await fetch(`/api/autopilot?tz=${encodeURIComponent(browserTimeZone())}`, { cache: "no-store" }).then((response) => response.json()).catch(() => null)) as ({ ok?: boolean } & View) | null;
    if (data?.ok) setView(data);
  }, []);

  useEffect(() => {
    void load();
    const events = [TASKS_CHANGED_EVENT, FOLLOW_UPS_CHANGED_EVENT, SCHEDULES_CHANGED_EVENT];
    for (const name of events) window.addEventListener(name, load);
    return () => {
      for (const name of events) window.removeEventListener(name, load);
    };
  }, [load]);

  async function act(step: Step, action: "apply" | "skip" | "undo") {
    setBusy(`${action}:${step.id}`);
    try {
      const response = await fetch(`/api/autopilot/steps/${step.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, tz: browserTimeZone() }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "That didn't work.");
      toast.success(data.message || "Done.");
      changed();
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That didn't work.");
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function runNow() {
    setBusy("run");
    try {
      const response = await fetch(`/api/autopilot?tz=${encodeURIComponent(browserTimeZone())}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "run" }) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't check right now.");
      toast.success(data.message || "Checked.");
      changed();
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't check right now.");
    } finally {
      setBusy(null);
    }
  }

  async function setPermission(kind: AutoKind, value: boolean) {
    setView((current) => (current ? { ...current, settings: { ...current.settings, auto: { ...current.settings.auto, [kind]: value }, demoted: current.settings.demoted.filter((item) => item !== kind) } } : current));
    const response = await fetch("/api/autopilot", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ auto: { [kind]: value } }) }).catch(() => null);
    if (!response?.ok) {
      toast.error("Couldn't save that.");
      void load();
    }
  }

  async function setDailyCheck(enabled: boolean) {
    if (!view?.instruction) return;
    setView({ ...view, instruction: { ...view.instruction, enabled } });
    const response = await fetch(`/api/instructions/${view.instruction.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }) }).catch(() => null);
    if (!response?.ok) toast.error("Couldn't save that.");
    window.dispatchEvent(new Event(SCHEDULES_CHANGED_EVENT));
  }

  if (!view || !view.goals.length) return null;
  const titleOf = (goalId: string) => view.goals.find((goal) => goal.id === goalId)?.title ?? "A goal";
  const counts = view.goals.reduce<Record<GoalStatus, number>>((sum, goal) => ({ ...sum, [goal.status]: sum[goal.status] + 1 }), { blocked: 0, at_risk: 0, stalled: 0, on_track: 0 });
  const goals = allGoals ? view.goals : view.goals.slice(0, GOALS_SHOWN);
  const instruction = view.instruction;

  return (
    <section aria-labelledby="autopilot-heading" className="ai-glow rounded-[1.75rem] border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-cyan-50 p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-800">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${instruction?.enabled ? "animate-pulse bg-emerald-500" : "bg-slate-300"}`} />
            Autopilot
          </p>
          <h2 id="autopilot-heading" className="mt-1 text-lg font-semibold text-slate-950">Keeping your goals moving</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            {instruction?.lastRunAt ? `Checked ${since(instruction.lastRunAt)}` : "Not checked yet"}
            {instruction?.enabled && instruction.nextRunAt ? ` · next check ${when(instruction.nextRunAt)}` : instruction && !instruction.enabled ? " · daily check is off" : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runNow()}
          disabled={busy === "run"}
          className="rounded-full bg-gradient-to-r from-emerald-700 to-teal-600 px-4 py-1.5 text-xs font-medium text-white shadow-sm hover:from-emerald-800 disabled:opacity-60"
        >
          {busy === "run" ? "Checking your goals…" : "Check now"}
        </button>
      </div>

      <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Goals by status">
        {(Object.keys(STATUS) as GoalStatus[]).filter((status) => counts[status]).map((status) => (
          <li key={status} className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs text-slate-700">
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${STATUS[status].dot}`} />
            {counts[status]} {STATUS[status].label.toLowerCase()}
          </li>
        ))}
      </ul>

      {view.proposed.length ? (
        <div className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Needs your OK</h3>
          <ul className="mt-2 space-y-2">
            {view.proposed.map((step) => (
              <li key={step.id} className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm">
                <p className="text-xs text-amber-800"><span className="font-semibold">{titleOf(step.goalId)}</span> · {step.problem}</p>
                <p className="mt-1 text-sm font-semibold text-slate-950">{step.title}</p>
                {step.detail ? <p className="mt-0.5 text-xs leading-5 text-slate-600">{step.detail}</p> : null}
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {step.kind === "nudge" ? (
                    <a href="#follow-ups-heading" className="rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-3 py-1 text-xs font-medium text-white">Draft the nudge</a>
                  ) : (
                    <button type="button" onClick={() => void act(step, "apply")} disabled={busy !== null} className="rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-60">
                      {busy === `apply:${step.id}` ? "Working…" : "Do it"}
                    </button>
                  )}
                  <button type="button" onClick={() => void act(step, "skip")} disabled={busy !== null} className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">Skip</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {view.applied.length ? (
        <div className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Done</h3>
          <ul className="mt-2 divide-y divide-emerald-100 rounded-2xl border border-emerald-100 bg-white/80">
            {view.applied.map((step) => (
              <li key={step.id} className="flex items-start gap-2.5 px-4 py-2.5">
                <span aria-hidden="true" className="mt-0.5 text-emerald-600">✓</span>
                <span className="min-w-0 flex-1 text-sm text-slate-800">
                  {step.title}
                  <span className="block text-xs text-slate-500">{step.auto ? "By Autopilot" : "By you"}{step.resolvedAt ? `, ${since(step.resolvedAt)}` : ""}</span>
                </span>
                {step.canUndo ? (
                  <button type="button" onClick={() => void act(step, "undo")} disabled={busy !== null} className="shrink-0 text-xs font-medium text-teal-800 hover:underline disabled:opacity-60">Undo</button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-5">
        <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">How each goal is doing</h3>
        <ul className="mt-2 grid gap-2 sm:grid-cols-2">
          {goals.map((goal) => {
            const percent = goal.share === null ? null : Math.round(goal.share * 100);
            const style = STATUS[goal.status];
            return (
              <li key={goal.id} className="rounded-2xl border border-slate-200 bg-white p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="line-clamp-2 text-sm font-medium text-slate-950">{goal.title}</p>
                  <span className={`flex shrink-0 items-center gap-1 text-[11px] font-semibold ${style.text}`}>
                    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
                    {style.label}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600">{goal.forecast} · {goal.projectTitle}</p>
                {percent !== null ? (
                  <div className="mt-2 h-1.5 rounded-full bg-slate-100" role="img" aria-label={`${percent}% of planned sessions done`}>
                    <div className="h-1.5 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500" style={{ width: `${percent}%` }} />
                  </div>
                ) : null}
                <p className="mt-1.5 text-[11px] text-slate-500">
                  {goal.doneThisWeek} done this week{goal.doneLastWeek || goal.doneThisWeek ? ` · ${goal.doneLastWeek} the week before` : ""}
                </p>
                {goal.bottleneck ? <p className={`mt-1.5 text-xs ${style.text}`}><span className="font-semibold">Holding it back:</span> {goal.bottleneck.text}</p> : null}
              </li>
            );
          })}
        </ul>
        {view.goals.length > GOALS_SHOWN ? (
          <button type="button" onClick={() => setAllGoals((value) => !value)} aria-expanded={allGoals} className="mt-2 text-xs font-medium text-emerald-800 hover:underline">
            {allGoals ? "Show fewer" : `Show all ${view.goals.length} goals`}
          </button>
        ) : null}
      </div>

      {view.notes.length ? (
        <div className="mt-5 rounded-2xl bg-emerald-100/50 px-4 py-3">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-900">What Autopilot has learned</h3>
          <ul className="mt-1.5 space-y-1 text-sm text-emerald-950">
            {view.notes.map((note) => <li key={note}>{note}</li>)}
          </ul>
        </div>
      ) : null}

      <details className="group mt-4">
        <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-emerald-800 [&::-webkit-details-marker]:hidden">
          <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90">›</span>
          What Autopilot may do on its own
        </summary>
        <div className="mt-3 space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4">
          {PERMISSIONS.map(({ kind, label }) => (
            <div key={kind} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-slate-800">{label}</span>
              <div role="radiogroup" aria-label={label} className="flex rounded-full border border-slate-200 p-0.5 text-xs">
                {[{ value: false, text: "Ask me first" }, { value: true, text: "Do it, then tell me" }].map((option) => (
                  <button
                    key={option.text}
                    type="button"
                    role="radio"
                    aria-checked={view.settings.auto[kind] === option.value}
                    onClick={() => void setPermission(kind, option.value)}
                    className={`rounded-full px-2.5 py-1 font-medium ${view.settings.auto[kind] === option.value ? "bg-emerald-700 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                  >
                    {option.text}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <p className="border-t border-slate-100 pt-2.5 text-xs leading-5 text-slate-600">
            Emails always wait for you: Autopilot drafts nudges but never sends one. New steps for a goal are always suggestions. Everything it changes is listed above with an Undo.
          </p>
          {instruction ? (
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={instruction.enabled} onChange={(event) => void setDailyCheck(event.target.checked)} />
              Check my goals every weekday morning
            </label>
          ) : null}
        </div>
      </details>
    </section>
  );
}
