"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { browserTimeZone, SCHEDULES_CHANGED_EVENT } from "@/components/BriefingCard";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import { FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";
import { INBOX_CHANGED_EVENT } from "@/components/InboxCard";
import AwayPanel, { type AwayView } from "@/components/AwayPanel";
import ScrollList from "@/components/ScrollList";

type GoalStatus = "on_track" | "at_risk" | "blocked" | "stalled";
type AutoKind = "reschedule" | "book_time" | "new_date" | "send_nudge" | "send_reply" | "send_outreach";
type Switch = "recovery" | "react" | "alerts" | "replies" | "outreach" | "fromEmail" | "developments";
type DocumentMode = "off" | "weekly" | "check";
type Tab = "goals" | "away" | "settings";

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
];

/** Emails Autopilot may send from your Gmail itself. All wait for you until you allow them. */
const SEND_PERMISSIONS: Array<{ kind: AutoKind; label: string; needs?: Switch }> = [
  { kind: "send_nudge", label: "Follow-ups when someone hasn't replied (never the third, firmer one)" },
  { kind: "send_reply", label: "Replies it writes when someone you're waiting on writes back", needs: "replies" },
  { kind: "send_outreach", label: "Emails it writes to someone in your project memory who could help", needs: "outreach" },
];

const PREPARE_LABELS: Array<{ name: Switch; label: string }> = [
  { name: "replies", label: "Write a reply when someone you're waiting on writes back" },
  { name: "fromEmail", label: "If their email asks for something (a list, a proposal, a brief, slides), start making it" },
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

/** "What Autopilot has learned" shows this many notes, the rest on request. */
const NOTES_SHOWN = 4;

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
 * Autopilot on the Do page, right under the briefings, in three tabs: Goals (how each goal is really
 * doing, what is holding it back, what Autopilot has learned), While you were away (what it did and
 * wrote, with Undo), and Settings (which fixes it may make without asking, what it may write, and
 * whether it runs at all). Fixes waiting for the user's OK are in the inbox.
 */
export default function AutopilotCard() {
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<GoalStatus | null>(null);
  const [allNotes, setAllNotes] = useState(false);
  const [tab, setTab] = useState<Tab>("goals");
  const [away, setAway] = useState<AwayView | null>(null);
  const [seen, setSeen] = useState(false);
  const [failed, setFailed] = useState(false);
  const picked = useRef(false);

  const load = useCallback(async () => {
    const data = (await fetch(`/api/autopilot?tz=${encodeURIComponent(browserTimeZone())}`, { cache: "no-store" }).then((response) => response.json()).catch(() => null)) as ({ ok?: boolean } & View) | null;
    if (data?.ok) setView(data);
    setFailed(!data?.ok);
    const activity = (await fetch("/api/autopilot/away", { cache: "no-store" }).then((response) => response.json()).catch(() => null)) as ({ ok?: boolean } & AwayView) | null;
    if (activity?.ok) {
      setAway(activity);
      // Something new happened while the user was away: open on it, unless they already picked a tab.
      if (!picked.current && activity.newCount) setTab("away");
    }
  }, []);

  // Once the user has looked, what Autopilot did so far is no longer new (it stays marked for this visit).
  useEffect(() => {
    if (tab !== "away" || !away?.newCount || seen) return;
    setSeen(true);
    void fetch("/api/autopilot/away", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "seen" }) }).catch(() => undefined);
  }, [tab, away, seen]);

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

  if (!view) {
    // Always keep Autopilot's place on the page: a quiet placeholder while it loads, a retry if it could not.
    return (
      <section aria-labelledby="autopilot-heading" className="ai-glow rounded-[1.75rem] border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-cyan-50 p-6 shadow-sm">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-800">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
          Autopilot
        </p>
        <h2 id="autopilot-heading" className="mt-1 text-lg font-semibold text-slate-950">Keeping your goals moving</h2>
        {failed ? (
          <p className="mt-3 text-sm text-slate-600">
            Autopilot couldn&rsquo;t load just now.{" "}
            <button type="button" onClick={() => void load()} className="font-medium text-emerald-800 hover:underline">Try again</button>
          </p>
        ) : (
          <p className="mt-3 text-sm text-slate-500" aria-live="polite">Loading…</p>
        )}
      </section>
    );
  }
  const titleOf = (goalId: string) => view.goals.find((goal) => goal.id === goalId)?.title ?? "A goal";
  const counts = view.goals.reduce<Record<GoalStatus, number>>((sum, goal) => ({ ...sum, [goal.status]: sum[goal.status] + 1 }), { blocked: 0, at_risk: 0, stalled: 0, on_track: 0 });
  // A status chip narrows the list; a filter whose goals are all gone shows everything again.
  const filter = statusFilter && counts[statusFilter] ? statusFilter : null;
  const goals = filter ? view.goals.filter((goal) => goal.status === filter) : view.goals;
  const notes = allNotes ? view.notes : view.notes.slice(0, NOTES_SHOWN);
  const instruction = view.instruction;
  const paused = Boolean(instruction && !instruction.enabled);
  const newCount = seen ? 0 : away?.newCount ?? 0;
  const choose = (next: Tab) => {
    picked.current = true;
    setTab(next);
  };
  const TABS: Array<{ value: Tab; text: string }> = [
    { value: "goals", text: "Goals" },
    { value: "away", text: "While you were away" },
    { value: "settings", text: "Settings" },
  ];

  return (
    <section aria-labelledby="autopilot-heading" className="ai-glow rounded-[1.75rem] border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-cyan-50 p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-800">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${paused ? "bg-slate-300" : "animate-pulse bg-emerald-500"}`} />
            Autopilot{paused ? <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] tracking-normal text-slate-700">Paused</span> : null}
          </p>
          <h2 id="autopilot-heading" className="mt-1 text-lg font-semibold text-slate-950">Keeping your goals moving</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            {instruction?.lastRunAt ? `Checked ${since(instruction.lastRunAt)}` : "Not checked yet"}
            {instruction?.enabled && instruction.nextRunAt ? ` · next check ${when(instruction.nextRunAt)}` : paused ? " · paused, turn it on in Settings" : ""}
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

      {view.proposed.length ? (
        <a href="#inbox-heading" className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-white px-4 py-3 text-sm text-slate-800 shadow-sm hover:border-emerald-300">
          <span>
            <span className="font-semibold text-slate-950">{view.proposed.length} fix{view.proposed.length === 1 ? "" : "es"} waiting for your OK</span>
            <span className="block text-xs text-slate-600">{[...new Set(view.proposed.map((step) => titleOf(step.goalId)))].slice(0, 3).join(" · ")}</span>
          </span>
          <span className="shrink-0 whitespace-nowrap text-xs font-medium text-emerald-800">Open inbox ↓</span>
        </a>
      ) : null}

      <div role="tablist" aria-label="Autopilot" className="mt-4 flex w-full flex-nowrap overflow-x-auto rounded-full sm:overflow-visible border border-emerald-200 bg-white/80 p-0.5 text-xs shadow-sm [scrollbar-width:none] sm:w-fit">
        {TABS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            id={`autopilot-tab-${option.value}`}
            aria-selected={tab === option.value}
            aria-controls="autopilot-panel"
            onClick={() => choose(option.value)}
            className={`flex flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 font-medium transition-colors sm:flex-none ${tab === option.value ? "bg-gradient-to-r from-emerald-700 to-teal-600 text-white shadow-sm" : "text-slate-600 hover:bg-emerald-50"}`}
          >
            {option.text}
            {option.value === "away" && newCount ? (
              <span className={`rounded-full px-1.5 text-[10px] font-semibold ${tab === "away" ? "bg-white/25 text-white" : "bg-teal-700 text-white"}`}>{newCount}</span>
            ) : null}
          </button>
        ))}
      </div>

      <div id="autopilot-panel" role="tabpanel" aria-labelledby={`autopilot-tab-${tab}`} className="mt-4">
        {tab === "goals" ? (
          view.goals.length ? (
            <>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Show goals by status">
                {(Object.keys(STATUS) as GoalStatus[]).filter((status) => counts[status]).map((status) => (
                  <button
                    key={status}
                    type="button"
                    aria-pressed={filter === status}
                    onClick={() => setStatusFilter(filter === status ? null : status)}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition-colors ${filter === status ? "border-emerald-600 bg-emerald-700 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300"}`}
                  >
                    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${STATUS[status].dot}`} />
                    {counts[status]} {STATUS[status].label.toLowerCase()}
                  </button>
                ))}
                {filter ? (
                  <button type="button" onClick={() => setStatusFilter(null)} className="px-1 text-xs font-medium text-emerald-800 hover:underline">Show all {view.goals.length}</button>
                ) : null}
              </div>
              <ScrollList label="Goals Autopilot is watching" maxHeight="28rem" className="mt-3">
              <ul className="grid gap-2 sm:grid-cols-2">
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
              </ScrollList>
              {view.notes.length ? (
                <div className="mt-4 rounded-2xl bg-emerald-100/50 px-4 py-3">
                  <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-900">What Autopilot has learned</h3>
                  <ul className="mt-1.5 space-y-1 text-sm text-emerald-950">
                    {notes.map((note) => <li key={note}>{note}</li>)}
                  </ul>
                  {view.notes.length > NOTES_SHOWN ? (
                    <button type="button" onClick={() => setAllNotes((value) => !value)} aria-expanded={allNotes} className="mt-1.5 text-xs font-medium text-emerald-800 hover:underline">
                      {allNotes ? "Show fewer" : `Show all ${view.notes.length}`}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : (
            <p className="rounded-2xl border border-emerald-100 bg-white/90 px-4 py-3 text-sm text-slate-600">No open goals right now. Add one in Goals and Autopilot starts keeping it moving.</p>
          )
        ) : null}

        {tab === "away" ? <AwayPanel view={away} onChanged={() => void load()} /> : null}

        {tab === "settings" ? (
          <ScrollList label="Autopilot settings" maxHeight="28rem">
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <label className="flex items-start gap-2.5 text-sm text-slate-900">
                <input type="checkbox" className="mt-1" checked={Boolean(instruction?.enabled)} disabled={!instruction} onChange={(event) => void setDailyCheck(event.target.checked)} />
                <span>
                  <span className="font-semibold">Autopilot is {paused ? "paused" : "on"}</span>
                  <span className="block text-xs leading-5 text-slate-600">It checks your goals every weekday morning. Turning it off pauses everything it starts on its own.</span>
                </span>
              </label>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">What it may change on its own</h3>
              <div className="mt-3 space-y-2.5">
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
                          className={`whitespace-nowrap rounded-full px-2.5 py-1 font-medium ${view.settings.auto[kind] === option.value ? "bg-emerald-700 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                        >
                          {option.text}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-3 border-t border-slate-100 pt-2.5 text-xs leading-5 text-slate-600">
                Anything set to &ldquo;Ask me first&rdquo; waits in your inbox. Every change it makes is listed under While you were away, with an Undo.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">What it may send for you</h3>
              <p className="mt-1.5 text-xs leading-5 text-slate-600">Emails go from your Gmail. Until you allow a kind here, every email it writes waits in your inbox for you to press Send.</p>
              <div className="mt-3 space-y-2.5">
                {SEND_PERMISSIONS.map(({ kind, label, needs }) => {
                  const off = needs ? !view.settings[needs] : false;
                  return (
                    <div key={kind} className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`text-sm ${off ? "text-slate-400" : "text-slate-800"}`}>
                        {label}
                        {off ? <span className="block text-xs text-slate-500">Turn on writing these below first.</span> : null}
                      </span>
                      <div role="radiogroup" aria-label={`Send: ${label}`} className="flex rounded-full border border-slate-200 p-0.5 text-xs">
                        {[{ value: false, text: "Wait for me to press Send" }, { value: true, text: "Send it, then tell me" }].map((option) => (
                          <button
                            key={option.text}
                            type="button"
                            role="radio"
                            aria-checked={view.settings.auto[kind] === option.value}
                            disabled={off && option.value}
                            onClick={() => void setPermission(kind, option.value)}
                            className={`whitespace-nowrap rounded-full px-2.5 py-1 font-medium disabled:cursor-not-allowed disabled:opacity-50 ${view.settings.auto[kind] === option.value ? "bg-emerald-700 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                          >
                            {option.text}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 border-t border-slate-100 pt-2.5 text-xs leading-5 text-slate-600">
                A sent email can&rsquo;t be taken back, so it&rsquo;s sent only when the address is known and nothing in it is left for you to fill in; otherwise it waits for you. Everything it sends is listed under While you were away, and Mate-E then watches for the reply.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">What it may write for you</h3>
              <div className="mt-3 space-y-2">
                {PREPARE_LABELS.map(({ name, label }) => (
                  <label key={name} className="flex items-start gap-2 text-sm leading-6 text-slate-800">
                    <input type="checkbox" className="mt-1.5" checked={view.settings[name]} disabled={name === "fromEmail" && !view.settings.replies} onChange={(event) => void setSwitch(name, event.target.checked)} />
                    {label}
                  </label>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <span className="text-sm text-slate-800">Do work for goals itself: compile lists, research, write plans, briefs and presentations</span>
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
              <label className="mt-3 flex items-start gap-2 text-sm leading-6 text-slate-800">
                <input type="checkbox" className="mt-1.5" checked={view.settings.developments !== false} disabled={view.settings.documents === "off"} onChange={(event) => void setSwitch("developments", event.target.checked)} />
                <span>
                  When something new comes up for a goal (a reply, an event done, a file you attach, a conversation about it) and it now needs a document, start it right away
                  <span className="block text-xs leading-5 text-slate-500">At most one per goal every few days, and two a day in all.</span>
                </span>
              </label>
              <p className="mt-3 text-xs leading-5 text-slate-600">
                Replies and emails wait in your inbox until you press Send, unless you let it send them above. Documents are saved as drafts on the goal, and each one uses one of your plan&rsquo;s background jobs for the day.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">When it acts and tells you</h3>
              <div className="mt-3 space-y-2">
                {SWITCH_LABELS.map(({ name, label }) => (
                  <label key={name} className="flex items-start gap-2 text-sm leading-6 text-slate-800">
                    <input type="checkbox" className="mt-1.5" checked={view.settings[name]} onChange={(event) => void setSwitch(name, event.target.checked)} />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          </div>
          </ScrollList>
        ) : null}
      </div>
    </section>
  );
}