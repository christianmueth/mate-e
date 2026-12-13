"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import WaitOnForm, { FOLLOW_UP_HINT, FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";

export const TASKS_CHANGED_EVENT = "mate-e:tasks-changed";

type Task = {
  id: string;
  title: string;
  status: string;
  priority: number;
  dueAt: string | null;
  parentId: string | null;
  source: string;
  recurrenceRule: string | null;
  streak?: number;
};

type Waiting = { contactName: string; waitUntil: string; due: boolean };

/** Open tasks in the active project, with one-click complete. Refreshes when the assistant changes things. */
export default function TaskListCard() {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [adding, setAdding] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<Record<string, Waiting>>({});
  const [waitFormFor, setWaitFormFor] = useState<string | null>(null);
  const [askAfter, setAskAfter] = useState<{ id: string; title: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/tasks", { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean; tasks?: Task[] };
      if (data.ok) setTasks(data.tasks || []);
    } catch {
      setTasks((current) => current ?? []);
    }
    try {
      const response = await fetch("/api/follow-ups", { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean; followUps?: Array<{ taskId: string } & Waiting> };
      if (data.ok) setWaiting(Object.fromEntries((data.followUps ?? []).map((item) => [item.taskId, item])));
    } catch {
      // the task list still works without follow-up details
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

  async function complete(task: Task) {
    setBusyId(task.id);
    setTasks((current) => current?.filter((item) => item.id !== task.id) ?? null);
    try {
      const response = await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "DONE" }),
      });
      if (!response.ok) throw new Error();
      toast.success(`Done: ${task.title}`);
      if (task.recurrenceRule) void load();
      // "Send proposal", "Email supplier"...: offer to track the reply.
      if (FOLLOW_UP_HINT.test(task.title) && !waiting[task.id] && !task.recurrenceRule) setAskAfter({ id: task.id, title: task.title });
    } catch {
      toast.error("Couldn't complete that task.");
      void load();
    } finally {
      setBusyId(null);
    }
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const title = adding.trim();
    if (!title) return;
    setAdding("");
    const response = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
    if (!response.ok) {
      toast.error("Couldn't add that task.");
      setAdding(title);
      return;
    }
    void load();
  }

  const now = Date.now();
  const topLevel = (tasks ?? []).filter((task) => !task.parentId);
  const subtasksOf = (id: string) => (tasks ?? []).filter((task) => task.parentId === id);

  return (
    <section className="rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Open tasks</p>
        {tasks ? <span className="text-xs text-slate-500">{tasks.length}</span> : null}
      </div>
      {askAfter ? (
        waitFormFor === askAfter.id ? (
          <WaitOnForm
            taskId={askAfter.id}
            taskTitle={askAfter.title}
            onDone={() => { setAskAfter(null); setWaitFormFor(null); void load(); }}
            onCancel={() => { setAskAfter(null); setWaitFormFor(null); }}
          />
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-950">
            <span className="min-w-0 flex-1">Finished &ldquo;{askAfter.title}&rdquo;. Waiting on someone&apos;s reply?</span>
            <button type="button" onClick={() => setWaitFormFor(askAfter.id)} className="rounded-full bg-amber-900 px-2.5 py-1 font-medium text-white">Track the reply</button>
            <button type="button" onClick={() => setAskAfter(null)} className="font-medium text-amber-900 hover:underline">No</button>
          </div>
        )
      ) : null}
      {tasks === null ? (
        <p className="mt-3 text-sm text-slate-500">Loading tasks…</p>
      ) : topLevel.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600">No open tasks. Add one below or ask Mate-E to plan the project.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {topLevel.map((task) => (
            <li key={task.id} className="py-2">
              <TaskRow task={task} now={now} busy={busyId === task.id} waiting={waiting[task.id]} onComplete={() => void complete(task)} onWait={() => setWaitFormFor(waitFormFor === task.id ? null : task.id)} />
              {waitFormFor === task.id && askAfter?.id !== task.id ? (
                <WaitOnForm taskId={task.id} taskTitle={task.title} onDone={() => { setWaitFormFor(null); void load(); }} onCancel={() => setWaitFormFor(null)} />
              ) : null}
              {subtasksOf(task.id).length ? (
                <ul className="ml-7 mt-1 space-y-1">
                  {subtasksOf(task.id).map((sub) => (
                    <li key={sub.id}><TaskRow task={sub} now={now} busy={busyId === sub.id} waiting={waiting[sub.id]} onComplete={() => void complete(sub)} small /></li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(event) => void add(event)} className="mt-3 flex gap-2">
        <input
          value={adding}
          onChange={(event) => setAdding(event.target.value)}
          placeholder="Add a task"
          maxLength={160}
          aria-label="New task"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
        />
        <button type="submit" disabled={!adding.trim()} className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-medium text-white disabled:bg-slate-300">Add</button>
      </form>
    </section>
  );
}

function TaskRow({ task, now, busy, onComplete, onWait, waiting, small }: { task: Task; now: number; busy: boolean; onComplete: () => void; onWait?: () => void; waiting?: Waiting; small?: boolean }) {
  const due = task.dueAt ? new Date(task.dueAt) : null;
  const overdue = due ? due.getTime() < now : false;
  return (
    <div className="flex items-start gap-3">
      <button
        type="button"
        onClick={onComplete}
        disabled={busy}
        aria-label={`Complete ${task.title}`}
        className={`mt-0.5 shrink-0 rounded-full border-2 border-slate-300 hover:border-emerald-500 hover:bg-emerald-50 ${small ? "h-4 w-4" : "h-5 w-5"}`}
      />
      <div className="min-w-0 flex-1">
        <p className={`${small ? "text-xs" : "text-sm"} text-slate-900`}>
          {task.priority === 1 ? <span className="mr-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-rose-700">High</span> : null}
          {task.title}
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
          {due ? <span className={overdue ? "font-medium text-rose-700" : ""}>{overdue ? "Overdue · " : "Due "}{due.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</span> : null}
          {task.status === "DOING" ? <span>In progress</span> : null}
          {waiting ? (
            <span className={waiting.due ? "font-medium text-amber-800" : ""}>
              {waiting.due ? "Follow up with " : "Waiting on "}{waiting.contactName}
              {waiting.due ? "" : ` · check back ${new Date(waiting.waitUntil).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`}
            </span>
          ) : task.status === "WAITING" ? <span>Waiting</span> : null}
          {task.recurrenceRule ? <span>{task.streak ? `Repeats · ${task.streak} in a row` : "Repeats"}</span> : null}
          {task.source === "ai" ? <span>Added by Mate-E</span> : null}
        </p>
      </div>
      {onWait && !waiting ? (
        <button
          type="button"
          onClick={onWait}
          title="Track that you're waiting on someone for this task"
          className="shrink-0 rounded-full border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900"
        >
          Wait…
        </button>
      ) : null}
      <Link
        href={`/plan?task=${encodeURIComponent(task.id)}`}
        title="Break this task into steps and book time for it on the Plan page"
        className="shrink-0 rounded-full border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-600 hover:border-cyan-300 hover:bg-cyan-50 hover:text-cyan-900"
      >
        Plan →
      </Link>
    </div>
  );
}
