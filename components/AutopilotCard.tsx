"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { browserTimeZone, SCHEDULES_CHANGED_EVENT } from "@/components/BriefingCard";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import { FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";
import { INBOX_CHANGED_EVENT } from "@/components/InboxCard";
import { SHOW_AWAY_EVENT } from "@/components/AwayPanel";

type GoalStatus = "on_track" | "at_risk" | "blocked" | "stalled";
type AutoKind = "reschedule" | "book_time" | "new_date" | "send_nudge";
type Switch = "recovery" | "react" | "alerts" | "replies" | "outreach" | "fromEmail";
type DocumentMode = "off" | "weekly" | "check";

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
  settings: { auto: Record<AutoKind, boolean>; demoted: AutoKind[]; documents: DocumentMode } & Record<Switch, boolean>;
  instruction: { id: string; enabled: boolean; lastRunAt: string | null; nextRunAt: string | null } | null;
};

const STATUS: Record<GoalStatus, { label: string; dot: string; text: string }> = {
  blocked: { label: "Blocked", dot: "bg-rose-500", text: "text-rose-800" },
  at_risk: { label: "At risk", dot: "bg-amber-500", text: "text-amber-800" },
  stalled: { label: "Stalled", dot: "bg-slate-400", text: "text-slate-700" },
  on_track: { label: "On track", dot: "bg-emerald-500", text: "text-emerald-800" },
};

const PERMISSIONS: Array<{ kind: AutoKind; label: string }> = [
  { kind: "reschedule", label: "Move a session that was missed, or that needs a reply that hasn't come" },
  { kind: "book_time", label: "Book time for a goal, or for work that doesn't need the reply" },
  { kind: "new_date", label: "Push back a target date that has passed or can't be met" },
  { kind: "send_nudge", label: "Send the follow-up when someone hasn't replied (never the third, firmer one)" },
];

const PREPARE_LABELS: Array<{ name: Switch; label: string }> = [
  { name: "replies", label: "Write a reply when someone you're waiting on writes back" },
  { name: "fromEmail", label: "If their email asks for something (a proposal, a brief, slides), start writing it" },
  { name: "outreach", label: "Write an email to someone in your project memory when a goal needs their help" },
];

const DOCUMENT_OPTIONS: Array<{ value: DocumentMode; text: string }> = [
  { value: "off", text: "Off" },
  { value: "weekly", text: "Once a week" },
  { value: "check", text: "With each daily check" },
];

const SWITCH_LABELS: Array<{ name: Switch; label: string }> = [
  { name: "recovery", label: "Rescue goals stuck on someone's reply: write the follow-up, find work that can go ahead, and warn me about the deadline" },
  { name: "react", label: "Check within minutes when a reply comes, a session is missed or a goal changes, not just once a day" },
  { name: "alerts", label: "Email me when a goal is at risk, so I don't have to open Mate-E to find out" },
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
 * waiting for the user's OK (in the inbox), what it did (in "While you were away"), what it has
 * learned, and its permissions: which fixes it may make without asking, and what it may write.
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
    const events = [TASKS_CHANGED_EVENT, FOLLOW_UPS_CHANGED_EVENT, SCHEDULES_CHANGED_EVENT, INBOX_CHANGED_EVENT];
    for (const name of events) window.addEventListener(name, load);
    return () => {
      for (const name of events) window.removeEventListener(name, load);
    };
  }, [load]);

  async function runNow() {
    setBusy("run");
    try {
      const response = await fetch(`/api/autopilot?tz=${encodeURIComponent(browserTimeZone())}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "run" }) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't check right now.");
      toast.success(data.message || "Checked.");
      changed();
      window.dispatchEvent(new Event(INBOX_CHANGED_EVENT));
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

  async function setSwitch(name: Switch, value: boolean) {
    setView((current) => (current ? { ...current, settings: { ...current.settings, [name]: value } } : current));
    const response = await fetch("/api/autopilot", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [name]: value }) }).catch(() => null);
    if (!response?.ok) {
      toast.error("Couldn't save that.");
      void load();
    }
  }

  async function setDocuments(documents: DocumentMode) {
    setView((current) => (current ? { ...current, settings: { ...current.settings, documents } } : current));
    const response = await fetch("/api/autopilot", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documents }) }).catch(() => null);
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
        <a href="#inbox-heading" className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-white px-4 py-3 text-sm text-slate-800 shadow-sm hover:border-emerald-300">
          <span>
            <span className="font-semibold text-slate-950">{view.proposed.length} fix{view.proposed.length === 1 ? "" : "es"} waiting for your OK</span>
            <span className="block text-xs text-slate-600">{[...new Set(view.proposed.map((step) => titleOf(step.goalId)))].slice(0, 3).join(" · ")}</span>
          </span>
          <span className="shrink-0 whitespace-nowrap text-xs font-medium text-emerald-800">Open inbox ↑</span>
        </a>
      ) : null}

      {view.applied.length ? (
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event(SHOW_AWAY_EVENT))}
          className="mt-3 flex w-full items-center justify-between gap-3 rounded-2xl border border-emerald-100 bg-white/80 px-4 py-2.5 text-left text-sm text-slate-800 hover:border-emerald-300"
        >
          <span>
            <span aria-hidden="true" className="mr-1.5 text-emerald-600">✓</span>
            Autopilot did {view.applied.filter((step) => step.auto).length || view.applied.length} thing{(view.applied.filter((step) => step.auto).length || view.applied.length) === 1 ? "" : "s"} in the last 3 days
          </span>
          <span className="shrink-0 whitespace-nowrap text-xs font-medium text-emerald-800">See what, with Undo ↓</span>
        </button>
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
          Permissions and activity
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
            Follow-ups wait in your inbox unless you let them go on their own above. New steps for a goal are always suggestions. Every change to your calendar or dates is listed above with an Undo.
          </p>
          <div className="space-y-2 border-t border-slate-100 pt-2.5">
            {SWITCH_LABELS.map(({ name, label }) => (
              <label key={name} className="flex items-start gap-2 text-xs leading-5 text-slate-700">
                <input type="checkbox" className="mt-1" checked={view.settings[name]} onChange={(event) => void setSwitch(name, event.target.checked)} />
                {label}
              </label>
            ))}
          </div>
          {instruction ? (
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={instruction.enabled} onChange={(event) => void setDailyCheck(event.target.checked)} />
              Autopilot is on: check my goals every weekday morning (off pauses everything it starts on its own)
            </label>
          ) : null}

          <div className="space-y-2.5 border-t border-slate-100 pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">What Autopilot may write for you</h3>
            {PREPARE_LABELS.map(({ name, label }) => (
              <label key={name} className="flex items-start gap-2 text-xs leading-5 text-slate-700">
                <input type="checkbox" className="mt-1" checked={view.settings[name]} disabled={name === "fromEmail" && !view.settings.replies} onChange={(event) => void setSwitch(name, event.target.checked)} />
                {label}
              </label>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-slate-800">Build briefs, researched documents and presentations for goals that need them</span>
              <div role="radiogroup" aria-label="How often Autopilot builds documents" className="flex rounded-full border border-slate-200 p-0.5 text-xs">
                {DOCUMENT_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={view.settings.documents === option.value}
                    onClick={() => void setDocuments(option.value)}
                    className={`whitespace-nowrap rounded-full px-2.5 py-1 font-medium ${view.settings.documents === option.value ? "bg-emerald-700 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                  >
                    {option.text}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs leading-5 text-slate-600">
              Replies and emails wait in your inbox: none goes out until you press Send. Documents are saved as drafts on the goal, and each one uses one of your plan&rsquo;s background jobs for the day.
            </p>
          </div>
        </div>
      </details>
    </section>
  );
}
