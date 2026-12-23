"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import Skeleton from "@/components/Skeleton";
import SectionIcon from "@/components/SectionIcon";
import ContactInput from "@/components/ContactInput";
import WaitOnForm, { FOLLOW_UP_HINT, FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";
import { DISCUSS_GOAL_EVENT, TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import ConflictNotice, { type ConflictReport } from "@/components/calendar/ConflictNotice";
import { confirmDialog } from "@/components/AppDialog";

export { TASKS_CHANGED_EVENT };

type Progress = {
  planned: number;
  done: number;
  missed: number;
  unchecked: number;
  upcoming: number;
  share: number | null;
  next: { eventId: string; title: string; start: string; end: string } | null;
  doneThisWeek: number;
  streak: number;
};

type Goal = {
  id: string;
  title: string;
  description: string | null;
  dueAt: string | null;
  status: string;
  priority: number;
  completedAt: string | null;
  position: number;
  progress: Progress;
  drafts?: Array<{ id: string; title: string; href: string; kind?: "document" | "presentation" }>;
  /** Its running summary: where it stands, what happened lately, what it needs next. */
  brief?: { summary: string; latest: string[]; needed: Array<{ what: string; kind: string; why: string }> } | null;
  /** Files attached for it in the assistant. */
  files?: number;
};

type CheckIn = { eventId: string; goalId: string; goalTitle: string; title: string; date: string; start: string; end: string };
type Waiting = { id: string; taskId: string; contactName: string; contactEmail: string | null; waitUntil: string; due: boolean; replyKind?: string | null };
type Payload = { project: { id: string; title: string }; goals: Goal[]; checkIns: CheckIn[]; research?: boolean };

const LENGTHS = [30, 45, 60, 90, 120];

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const shortTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
/** Local YYYY-MM-DD for an <input type="date">. */
const localDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
/** A target date is the end of that local day. */
const dueFromDay = (day: string) => (day ? new Date(`${day}T23:59`).toISOString() : null);

export function describeProgress(progress: Progress) {
  if (!progress.planned) return "No events planned yet";
  return `${progress.done} of ${progress.planned} event${progress.planned === 1 ? "" : "s"} done`;
}

/**
 * The project's goals. Each goal is worked on through calendar events;
 * progress is events checked off as done over events planned.
 */
export default function GoalsCard() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [failed, setFailed] = useState(false);
  const [waiting, setWaiting] = useState<Record<string, Waiting[]>>({});
  const [replied, setReplied] = useState<Record<string, Waiting[]>>({});
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; panel: "event" | "edit" | "wait" | "draft" } | null>(null);
  const [askAfter, setAskAfter] = useState<{ id: string; title: string; tracking: boolean } | null>(null);
  const [showAchieved, setShowAchieved] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/goals", { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean } & Partial<Payload>;
      if (!response.ok || !data.ok) throw new Error();
      setPayload({ project: data.project!, goals: data.goals ?? [], checkIns: data.checkIns ?? [], research: data.research });
      setFailed(false);
    } catch {
      setFailed(true);
    }
    try {
      const response = await fetch("/api/follow-ups", { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean; followUps?: Waiting[]; replies?: Waiting[] };
      if (data.ok) {
        setWaiting(byGoal(data.followUps ?? []));
        setReplied(byGoal(data.replies ?? []));
      }
    } catch {
      // goals still work without follow-up details
    }
  }, []);

  useEffect(() => {
    void load();
    const onChange = () => void load();
    window.addEventListener(TASKS_CHANGED_EVENT, onChange);
    window.addEventListener(FOLLOW_UPS_CHANGED_EVENT, onChange);
    return () => {
      window.removeEventListener(TASKS_CHANGED_EVENT, onChange);
      window.removeEventListener(FOLLOW_UPS_CHANGED_EVENT, onChange);
    };
  }, [load]);

  const changed = () => window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));

  async function patchGoal(goal: Goal, body: Record<string, unknown>, success: string) {
    setBusyId(goal.id);
    try {
      const response = await fetch(`/api/tasks/${goal.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't save that.");
      toast.success(success);
      changed();
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save that.");
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function achieve(goal: Goal) {
    if (await patchGoal(goal, { status: "DONE" }, `Achieved: ${goal.title}`)) {
      setOpen(null);
      // "Send the proposal", "Ask for a quote": offer to track the reply.
      if (FOLLOW_UP_HINT.test(goal.title) && !waiting[goal.id]?.length) setAskAfter({ id: goal.id, title: goal.title, tracking: false });
    }
  }

  async function remove(goal: Goal) {
    if (!(await confirmDialog({ title: `Delete the goal "${goal.title}"?`, message: "Its events stay on your calendar.", confirmLabel: "Delete goal", tone: "danger" }))) return;
    setBusyId(goal.id);
    try {
      const response = await fetch(`/api/tasks/${goal.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      toast.success("Goal deleted.");
      setOpen(null);
      changed();
    } catch {
      toast.error("Couldn't delete that goal.");
    } finally {
      setBusyId(null);
    }
  }

  async function checkOff(item: CheckIn, outcome: "done" | "missed") {
    setPayload((current) => current && { ...current, checkIns: current.checkIns.filter((other) => !(other.eventId === item.eventId && other.date === item.date)) });
    try {
      const response = await fetch(`/api/calendar/events/${item.eventId}/outcome`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: item.date, outcome }),
      });
      if (!response.ok) throw new Error();
      toast.success(outcome === "done" ? `Nice. "${item.title}" counted toward ${item.goalTitle}.` : `Marked "${item.title}" as missed.`);
      changed();
    } catch {
      toast.error("Couldn't save that.");
      void load();
    }
  }

  /** Put a goal at a new place in the open list and save the order (positions 0, 1, 2...). */
  async function reorder(goalId: string, toIndex: number) {
    if (!payload) return;
    const open = payload.goals.filter((goal) => goal.status !== "DONE");
    const from = open.findIndex((goal) => goal.id === goalId);
    if (from < 0 || toIndex < 0 || toIndex >= open.length || from === toIndex) return;
    const next = [...open];
    const [moved] = next.splice(from, 1);
    next.splice(toIndex, 0, moved);
    const changedGoals = next.map((goal, index) => ({ goal, index })).filter(({ goal, index }) => goal.position !== index);
    setPayload({ ...payload, goals: [...next.map((goal, index) => ({ ...goal, position: index })), ...payload.goals.filter((goal) => goal.status === "DONE")] });
    try {
      const results = await Promise.all(changedGoals.map(({ goal, index }) => fetch(`/api/tasks/${goal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ position: index }),
      })));
      if (results.some((response) => !response.ok)) throw new Error();
    } catch {
      toast.error("Couldn't save the new order.");
      void load();
    }
  }

  const goals = payload?.goals ?? [];
  const openGoals = goals.filter((goal) => goal.status !== "DONE");
  const achieved = goals.filter((goal) => goal.status === "DONE");
  const now = Date.now();

  return (
    <section aria-labelledby="goals-heading" className="ai-card rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <p id="goals-heading" className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500"><SectionIcon name="goals" />Goals</p>
          {payload ? <p className="mt-0.5 truncate text-xs text-slate-500">in {payload.project.title}</p> : null}
        </div>
        {payload && !adding ? (
          <button type="button" onClick={() => setAdding(true)} className="shrink-0 rounded-full bg-slate-950 px-3 py-1 text-xs font-medium text-white">
            New goal
          </button>
        ) : null}
      </div>

      {adding ? <GoalForm onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); changed(); }} /> : null}

      {payload?.checkIns.length ? (
        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
          <p className="text-xs font-semibold text-amber-950">Did you do this?</p>
          <ul className="mt-2 space-y-2">
            {payload.checkIns.map((item) => (
              <li key={`${item.eventId}:${item.date}`} className="flex items-center gap-2 text-xs text-amber-950">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{item.title}</span>
                  <span className="text-amber-900/80"> · {shortDate(item.start)} {shortTime(item.start)}{item.title !== item.goalTitle ? ` · ${item.goalTitle}` : ""}</span>
                </span>
                <button type="button" onClick={() => void checkOff(item, "done")} className="shrink-0 whitespace-nowrap rounded-full bg-emerald-700 px-2.5 py-1 font-medium text-white">Done</button>
                <button type="button" onClick={() => void checkOff(item, "missed")} className="shrink-0 whitespace-nowrap rounded-full border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-900">Missed</button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {askAfter ? (
        askAfter.tracking ? (
          <WaitOnForm taskId={askAfter.id} taskTitle={askAfter.title} onDone={() => { setAskAfter(null); void load(); }} onCancel={() => setAskAfter(null)} />
        ) : (
          <div className="mt-3 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-950">
            <span className="min-w-0 flex-1">Achieved &ldquo;{askAfter.title}&rdquo;. Waiting on someone&apos;s reply?</span>
            <button type="button" onClick={() => setAskAfter({ ...askAfter, tracking: true })} className="shrink-0 whitespace-nowrap rounded-full bg-amber-900 px-2.5 py-1 font-medium text-white">Track the reply</button>
            <button type="button" onClick={() => setAskAfter(null)} className="shrink-0 font-medium text-amber-900 hover:underline">No</button>
          </div>
        )
      ) : null}

      {payload === null ? (
        failed ? <p className="mt-3 text-sm text-slate-500">Couldn&apos;t load your goals.</p> : <Skeleton label="Loading goals…" rowClassName="h-16" />
      ) : openGoals.length === 0 && !adding ? (
        <p className="mt-3 text-sm leading-6 text-slate-600">
          No goals yet. Add what you want to achieve in this project, then put events for it on your calendar. Progress counts the events you check off.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {openGoals.map((goal, index) => {
            const panel = open?.id === goal.id ? open.panel : null;
            const toggle = (next: "event" | "edit" | "wait" | "draft") => setOpen(panel === next ? null : { id: goal.id, panel: next });
            return (
              <li
                key={goal.id}
                className={`py-3 ${dragId === goal.id ? "opacity-50" : ""}`}
                onDragOver={(event) => { if (dragId) event.preventDefault(); }}
                onDrop={(event) => { event.preventDefault(); if (dragId) void reorder(dragId, index); setDragId(null); }}
              >
                <GoalRow
                  dragHandle={openGoals.length > 1 ? (
                    <button
                      type="button"
                      draggable
                      onDragStart={(event) => { setDragId(goal.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", goal.id); }}
                      onDragEnd={() => setDragId(null)}
                      onKeyDown={(event) => {
                        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                          event.preventDefault();
                          void reorder(goal.id, index + (event.key === "ArrowUp" ? -1 : 1));
                        }
                      }}
                      aria-label={`Reorder ${goal.title}. Drag, or use the up and down arrow keys.`}
                      title="Drag to reorder"
                      className="mt-0.5 shrink-0 cursor-grab select-none rounded px-0.5 text-slate-300 hover:text-slate-600 active:cursor-grabbing"
                    >
                      ⠿
                    </button>
                  ) : null}
                  goal={goal}
                  now={now}
                  busy={busyId === goal.id}
                  waiting={waiting[goal.id] ?? []}
                  replied={replied[goal.id] ?? []}
                  onAchieve={() => void achieve(goal)}
                  onEvent={() => toggle("event")}
                  onEdit={() => toggle("edit")}
                  onWait={() => toggle("wait")}
                  onDraft={() => toggle("draft")}
                />
                {panel === "event" ? <EventForm goal={goal} onCancel={() => setOpen(null)} onSaved={() => { setOpen(null); changed(); }} /> : null}
                {panel === "edit" ? (
                  <GoalForm
                    goal={goal}
                    onCancel={() => setOpen(null)}
                    onSaved={() => { setOpen(null); changed(); }}
                    onDelete={() => void remove(goal)}
                  />
                ) : null}
                {panel === "draft" ? <DraftForm goal={goal} research={Boolean(payload?.research)} onCancel={() => setOpen(null)} onSaved={() => { setOpen(null); void load(); }} /> : null}
                {panel === "wait" ? <WaitOnForm taskId={goal.id} taskTitle={goal.title} already={(waiting[goal.id] ?? []).map((item) => item.contactName)} onDone={() => { setOpen(null); void load(); }} onCancel={() => setOpen(null)} /> : null}
              </li>
            );
          })}
        </ul>
      )}

      {achieved.length ? (
        <div className="mt-2">
          <button type="button" onClick={() => setShowAchieved((value) => !value)} className="text-xs font-medium text-slate-500 hover:underline">
            {showAchieved ? "Hide" : "Show"} achieved ({achieved.length})
          </button>
          {showAchieved ? (
            <ul className="mt-2 space-y-1">
              {achieved.map((goal) => (
                <li key={goal.id} className="flex items-center gap-2 text-xs text-slate-500">
                  <span aria-hidden className="text-emerald-600">✓</span>
                  <span className="min-w-0 flex-1 truncate line-through">{goal.title}</span>
                  <span>{describeProgress(goal.progress)}</span>
                  <button type="button" disabled={busyId === goal.id} onClick={() => void patchGoal(goal, { status: "TODO" }, `Reopened: ${goal.title}`)} className="font-medium text-slate-600 hover:underline">
                    Reopen
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** What the goal needs now, from its running summary; opens to where it stands and what changed. */
function GoalBriefLine({ goal }: { goal: Goal }) {
  const brief = goal.brief;
  const files = goal.files ?? 0;
  const filesText = files ? `${files} file${files === 1 ? "" : "s"}` : "";
  if (!brief?.summary && !brief?.needed.length) {
    return filesText ? <p className="mt-1 text-xs text-slate-500">{filesText} for Mate-E to use</p> : null;
  }
  const first = brief.needed[0];
  return (
    <details className="mt-1.5 rounded-xl border border-indigo-100 bg-indigo-50/50 px-2.5 py-1.5 text-xs">
      <summary className="cursor-pointer text-indigo-950 marker:text-indigo-400">
        {first ? <><span className="font-semibold">Needed now:</span> {first.what}</> : <span className="font-semibold">Where it stands</span>}
        {filesText ? <span className="text-indigo-700/80"> · {filesText}</span> : null}
      </summary>
      <div className="mt-1.5 space-y-1.5 text-slate-700">
        {brief.summary ? <p>{brief.summary}</p> : null}
        {brief.latest.length ? (
          <div>
            <p className="font-semibold text-slate-900">Latest</p>
            <ul className="list-disc space-y-0.5 pl-4">{brief.latest.map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        ) : null}
        {brief.needed.length ? (
          <div>
            <p className="font-semibold text-slate-900">Needed next</p>
            <ul className="list-disc space-y-0.5 pl-4">{brief.needed.map((need) => <li key={need.what}>{need.what}{need.why ? <span className="text-slate-500"> · {need.why}</span> : null}</li>)}</ul>
          </div>
        ) : null}
        <p className="text-[11px] text-slate-500">Mate-E updates this as you finish events, people reply, and you talk about the goal or attach files.</p>
      </div>
    </details>
  );
}

function byGoal(items: Waiting[]) {
  const grouped: Record<string, Waiting[]> = {};
  for (const item of items) (grouped[item.taskId] ??= []).push(item);
  return grouped;
}

/** "Dana", "Dana and Kim", "Dana, Kim and Lee". */
function names(items: Waiting[]) {
  const list = items.map((item) => item.contactName);
  return list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : list[0] ?? "";
}

const REPLY_WORDS: Record<string, string> = { action: "asked you for something", resolved: "replied", reply: "replied" };

function GoalRow({ goal, now, busy, waiting, replied, onAchieve, onEvent, onEdit, onWait, onDraft, dragHandle }: {
  goal: Goal;
  dragHandle?: React.ReactNode;
  now: number;
  busy: boolean;
  waiting: Waiting[];
  replied: Waiting[];
  onAchieve: () => void;
  onEvent: () => void;
  onEdit: () => void;
  onWait: () => void;
  onDraft: () => void;
}) {
  const { progress } = goal;
  const due = goal.dueAt ? new Date(goal.dueAt) : null;
  const overdue = due ? due.getTime() < now : false;
  const percent = progress.share === null ? null : Math.round(progress.share * 100);
  return (
    <div className="flex items-start gap-2">
      {dragHandle}
      <button
        type="button"
        onClick={onAchieve}
        disabled={busy}
        aria-label={`Mark ${goal.title} achieved`}
        title="Mark achieved"
        className="mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 border-slate-300 hover:border-emerald-500 hover:bg-emerald-50"
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-slate-950">
          {goal.priority === 1 ? <span className="mr-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-rose-700">High</span> : null}
          {goal.title}
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
          <span>{describeProgress(progress)}</span>
          {progress.unchecked ? <span className="text-amber-800">{progress.unchecked} to check off</span> : null}
          {progress.streak >= 2 ? <span className="font-medium text-emerald-700">{progress.streak} in a row</span> : null}
          {due ? <span className={overdue ? "font-medium text-rose-700" : ""}>{overdue ? "Past target · " : "Target "}{shortDate(due.toISOString())}</span> : null}
          {waiting.some((item) => item.due) ? (
            <span className="font-medium text-amber-800">Follow up with {names(waiting.filter((item) => item.due))}</span>
          ) : null}
          {waiting.some((item) => !item.due) ? <span>Waiting on {names(waiting.filter((item) => !item.due))}</span> : null}
          {replied.map((item) => (
            <a key={item.id} href="/do#follow-ups-heading" className="font-medium text-indigo-800 hover:underline">
              {item.contactName} {REPLY_WORDS[item.replyKind ?? ""] ?? "replied"}
            </a>
          ))}
        </p>
        {percent !== null ? (
          <div className="mt-2 h-1.5 rounded-full bg-slate-100" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={`${goal.title} progress`}>
            <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${percent}%` }} />
          </div>
        ) : null}
        {goal.drafts?.length ? (
          <p className="mt-1 flex flex-wrap gap-x-2 text-xs">
            {goal.drafts.map((draft) => (
              <Link key={draft.id} href={draft.href} className="truncate font-medium text-indigo-800 hover:underline">{draft.kind === "presentation" ? "Presentation" : "Draft"}: {draft.title}</Link>
            ))}
          </p>
        ) : null}
        <GoalBriefLine goal={goal} />
        <p className="mt-1.5 text-xs text-slate-600">
          {progress.next ? <>Next event: {shortDate(progress.next.start)}, {shortTime(progress.next.start)}</> : "No upcoming event."}
        </p>
        <div className="button-row -mt-1.5 flex flex-nowrap gap-1.5 whitespace-nowrap [&>*]:shrink-0">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(DISCUSS_GOAL_EVENT, { detail: { goalId: goal.id, title: goal.title } }))}
            title="Talk it through with Mate-E, and attach files it should use for this goal"
            className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-900 hover:border-teal-400"
          >
            Discuss
          </button>
          <button type="button" onClick={onEvent} className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-900 hover:border-emerald-400">
            + Event
          </button>
          <Link
            href={`/plan?task=${encodeURIComponent(goal.id)}`}
            title="Have Mate-E plan a series of events for this goal"
            className="rounded-full border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-600 hover:border-cyan-300 hover:bg-cyan-50 hover:text-cyan-900"
          >
            Plan
          </Link>
          <button type="button" onClick={onDraft} title="Have Mate-E write a proposal, email, brief or presentation for this goal" className="rounded-full border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-900">
            Draft
          </button>
          <button
            type="button"
            onClick={onWait}
            title={waiting.length ? "Add someone else you're waiting on for this goal" : "Track that you're waiting on someone for this goal"}
            className="rounded-full border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900"
          >
            {waiting.length ? "+ Waiting on" : "Waiting on"}
          </button>
          <button type="button" onClick={onEdit} className="rounded-full border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
            Edit
          </button>
        </div>
      </div>
    </div>
  );
}

/** Create a goal in the current project, or edit one. A goal always stays in its project. */
function GoalForm({ goal, onSaved, onCancel, onDelete }: { goal?: Goal; onSaved: () => void; onCancel: () => void; onDelete?: () => void }) {
  const [title, setTitle] = useState(goal?.title ?? "");
  const [target, setTarget] = useState(goal?.dueAt ? localDay(new Date(goal.dueAt)) : "");
  const [why, setWhy] = useState(goal?.description ?? "");
  const [saving, setSaving] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const body = { title: title.trim(), dueAt: dueFromDay(target), description: why.trim() || null };
      const response = await fetch(goal ? `/api/tasks/${goal.id}` : "/api/tasks", {
        method: goal ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't save the goal.");
      toast.success(goal ? "Goal updated." : `Goal added: ${body.title}`);
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save the goal.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="mt-3 grid gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-700">
        {goal ? "Goal" : "What do you want to achieve?"}
        <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} required autoFocus={!goal} placeholder="e.g. Run a 10k" className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-slate-900" />
      </label>
      <div className="grid gap-2 sm:grid-cols-[auto_1fr]">
        <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-700">
          Target date (optional)
          <input type="date" value={target} onChange={(event) => setTarget(event.target.value)} className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-slate-900" />
        </label>
        <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-700">
          Why it matters (optional)
          <input value={why} onChange={(event) => setWhy(event.target.value)} maxLength={500} className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-slate-900" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving || !title.trim()} className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-medium text-white disabled:bg-slate-300">
          {saving ? "Saving…" : goal ? "Save" : "Add goal"}
        </button>
        <button type="button" onClick={onCancel} className="text-sm font-medium text-slate-600 hover:underline">Cancel</button>
        {onDelete ? <button type="button" onClick={onDelete} className="ml-auto text-sm font-medium text-rose-700 hover:underline">Delete goal</button> : null}
      </div>
    </form>
  );
}

/** Put an event for the goal on the calendar: a calendar event linked to the goal. */
function EventForm({ goal, onSaved, onCancel }: { goal: Goal; onSaved: () => void; onCancel: () => void }) {
  const tomorrow = new Date(Date.now() + 86_400_000);
  const [day, setDay] = useState(localDay(tomorrow));
  const [time, setTime] = useState("09:00");
  const [minutes, setMinutes] = useState(60);
  const [repeat, setRepeat] = useState<"NONE" | "DAILY" | "WEEKLY">("NONE");
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<ConflictReport | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const start = new Date(`${day}T${time}`);
    if (Number.isNaN(start.getTime())) return;
    await create(start, false);
  }

  /** Add the event. An overlap comes back as a conflict with two free alternatives. */
  async function create(start: Date, allowConflict: boolean) {
    setSaving(true);
    setConflict(null);
    try {
      const end = new Date(start.getTime() + minutes * 60_000);
      const response = await fetch("/api/calendar/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: goal.title,
          startsAt: start.toISOString(),
          endsAt: end.toISOString(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          recurrence: repeat,
          // A repeating event runs until the goal's target date.
          recurrenceUntil: repeat !== "NONE" && goal.dueAt ? goal.dueAt : null,
          taskId: goal.id,
          allowConflict,
        }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; conflict?: ConflictReport } | null;
      if (response.status === 409 && data?.conflict) {
        setConflict(data.conflict);
        return;
      }
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't add the event.");
      toast.success(`Event on ${shortDate(start.toISOString())} at ${shortTime(start.toISOString())} added to your calendar.`);
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't add the event.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="mt-3 grid gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3">
      <p className="text-xs font-medium text-emerald-950">Add an event for &ldquo;{goal.title}&rdquo; to your calendar</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-700">
          Day
          <input type="date" value={day} onChange={(event) => setDay(event.target.value)} required className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm font-normal" />
        </label>
        <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-700">
          Time
          <input type="time" value={time} onChange={(event) => setTime(event.target.value)} required className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm font-normal" />
        </label>
        <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-700">
          Length
          <select value={minutes} onChange={(event) => setMinutes(Number(event.target.value))} className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm font-normal">
            {LENGTHS.map((value) => <option key={value} value={value}>{value < 60 ? `${value} min` : `${value / 60} h`}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-700">
          Repeat
          <select value={repeat} onChange={(event) => setRepeat(event.target.value as typeof repeat)} className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm font-normal">
            <option value="NONE">Once</option>
            <option value="WEEKLY">Weekly</option>
            <option value="DAILY">Daily</option>
          </select>
        </label>
      </div>
      {repeat !== "NONE" ? (
        <p className="text-xs text-slate-600">{goal.dueAt ? `Repeats until the target date, ${shortDate(goal.dueAt)}.` : "Repeats until you stop it. Set a target date on the goal to end it there."}</p>
      ) : null}
      {conflict ? (
        <ConflictNotice
          report={conflict}
          busy={saving}
          onPick={(slot) => {
            const start = new Date(slot.start);
            setDay(localDay(start));
            setTime(`${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`);
            void create(start, false);
          }}
          onSaveAnyway={() => void create(new Date(`${day}T${time}`), true)}
        />
      ) : null}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={saving} className="rounded-xl bg-emerald-800 px-4 py-2 text-sm font-medium text-white disabled:bg-slate-300">
          {saving ? "Adding…" : "Add event"}
        </button>
        <button type="button" onClick={onCancel} className="text-sm font-medium text-slate-600 hover:underline">Cancel</button>
      </div>
    </form>
  );
}

const DRAFT_KINDS = [
  { id: "proposal", label: "Proposal" },
  { id: "email", label: "Email" },
  { id: "brief", label: "Brief" },
  { id: "presentation", label: "Presentation" },
] as const;

/** "Draft this": Mate-E writes a document for the goal from the project's context, optionally with cited web research. */
function DraftForm({ goal, research, onSaved, onCancel }: { goal: Goal; research: boolean; onSaved: () => void; onCancel: () => void }) {
  const [kind, setKind] = useState<(typeof DRAFT_KINDS)[number]["id"]>("proposal");
  const [notes, setNotes] = useState("");
  const [useResearch, setUseResearch] = useState(false);
  const [saving, setSaving] = useState(false);
  const [to, setTo] = useState("");
  const [toName, setToName] = useState("");

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await fetch("/api/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goalId: goal.id,
          template: kind,
          notes,
          research: research && useResearch,
          ...(kind === "email" && to.trim() ? { to: to.trim(), contactName: toName.trim() } : {}),
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; title?: string; href?: string; researchNote?: string | null } | null;
      if (!response.ok || !data?.ok || !data.href) throw new Error(data?.error || "Couldn't write the draft.");
      const href = data.href;
      toast.success(kind === "presentation" ? `Built "${data.title}"` : `Drafted "${data.title}"`, { description: data.researchNote || undefined, action: { label: "Open", onClick: () => { window.location.href = href; } } });
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't write the draft.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="mt-3 grid gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3">
      <p className="text-xs font-medium text-indigo-950">Draft something for &ldquo;{goal.title}&rdquo;</p>
      <div className="button-row -mt-3.5 flex flex-nowrap gap-1.5 whitespace-nowrap [&>*]:shrink-0" role="radiogroup" aria-label="What to draft">
        {DRAFT_KINDS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={kind === item.id}
            onClick={() => setKind(item.id)}
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${kind === item.id ? "bg-indigo-800 text-white" : "border border-indigo-200 bg-white text-indigo-900"}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {kind === "email" ? (
        <div className="grid min-w-0 gap-2 sm:grid-cols-[1fr_10rem]">
          <ContactInput
            value={to}
            onChange={setTo}
            onPick={(contact) => setToName(contact.name ?? "")}
            placeholder="To: a name or email (optional)"
            ariaLabel="Who the email is to"
            className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
          />
          <input value={toName} onChange={(event) => setToName(event.target.value)} placeholder="Their name" aria-label="Their name" maxLength={120} className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900" />
        </div>
      ) : null}
      <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-700">
        What should it cover? (optional)
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1500} rows={2} placeholder={kind === "presentation" ? "e.g. 8 slides for Wrenfield's office manager; end by asking for a site visit" : "e.g. For Wrenfield's office manager; weekly lawn care, $400/month"} className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-slate-900" />
      </label>
      {research ? (
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input type="checkbox" checked={useResearch} onChange={(event) => setUseResearch(event.target.checked)} />
          Research the web first (adds cited sources; takes longer)
        </label>
      ) : null}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={saving} className="rounded-xl bg-indigo-800 px-4 py-2 text-sm font-medium text-white disabled:bg-slate-300">
          {kind === "presentation"
            ? saving ? (useResearch ? "Researching and building…" : "Building your slides…") : "Build presentation"
            : saving ? (useResearch ? "Researching and writing…" : "Writing…") : "Write draft"}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="text-sm font-medium text-slate-600 hover:underline">Cancel</button>
      </div>
      <p className="text-[11px] text-slate-500">{kind === "presentation" ? "Saved to your capture presentations, ready to edit or download as PowerPoint." : "Saved to your captures, linked to this goal."} Counts as one AI request.</p>
    </form>
  );
}
