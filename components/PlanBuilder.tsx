"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import WorkspaceCalendarFoundation from "@/components/WorkspaceCalendarFoundation";
import { TASKS_CHANGED_EVENT } from "@/components/TaskListCard";
import type { PlanProposal, PlanTask } from "@/lib/plans";

/**
 * Plan page: describe a goal, Mate-E drafts tasks and books work blocks in your free
 * time, you review and edit, then add it. Nothing is saved until "Add to my plan", and
 * the whole plan can be undone in one click.
 */

type DraftSubtask = PlanTask["subtasks"][number] & { include: boolean };
type DraftTask = Omit<PlanTask, "subtasks"> & { include: boolean; includeBlock: boolean; subtasks: DraftSubtask[] };
type Applied = { actionId: string; summary: string; undone: boolean };

function toDraft(plan: PlanProposal): DraftTask[] {
  return plan.tasks.map((task) => ({
    ...task,
    include: true,
    includeBlock: Boolean(task.block),
    subtasks: task.subtasks.map((sub) => ({ ...sub, include: true })),
  }));
}

function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

function formatMinutes(minutes: number | null) {
  if (!minutes) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
}

/** Local "YYYY-MM-DDTHH:mm" pair to "Tue, Dec 15 · 9:00 – 10:30 AM". */
function formatBlock(block: { start: string; end: string }) {
  const start = new Date(block.start);
  const end = new Date(block.end);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return `${block.start} – ${block.end}`;
  const day = start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const time = (date: Date) => date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `${day} · ${time(start)} – ${time(end)}`;
}

const PRIORITY_LABEL: Record<number, string> = { 1: "High", 2: "Normal", 3: "Low" };

export default function PlanBuilder({ initialObjective = "", initialNotes = "", initialDeadline = "", autoStart = false }: {
  initialObjective?: string;
  initialNotes?: string;
  initialDeadline?: string;
  /** Build the plan right away (arriving from the command bar with a goal). */
  autoStart?: boolean;
}) {
  const [objective, setObjective] = useState(initialObjective);
  const [notes, setNotes] = useState(initialNotes);
  const [showNotes, setShowNotes] = useState(Boolean(initialNotes));
  const [deadline, setDeadline] = useState(/^\d{4}-\d{2}-\d{2}$/.test(initialDeadline) ? initialDeadline : "");
  const [generating, setGenerating] = useState(false);
  const [plan, setPlan] = useState<PlanProposal | null>(null);
  const [draft, setDraft] = useState<DraftTask[]>([]);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState<Applied | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Remount the calendar after changes so it reloads its events.
  const [calendarKey, setCalendarKey] = useState(0);

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current || !initialObjective.trim()) return;
    autoStarted.current = true;
    void generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on arrival
  }, []);

  const keptTasks = draft.filter((task) => task.include);
  const keptBlocks = keptTasks.filter((task) => task.includeBlock && task.block).length;

  async function generate() {
    if (!objective.trim() || generating) return;
    setGenerating(true);
    setError(null);
    setApplied(null);
    try {
      const response = await fetch("/api/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ objective, notes: showNotes ? notes : "", deadline: deadline || null, timeZone: browserTimeZone() }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; plan?: PlanProposal; error?: string } | null;
      if (!response.ok || !data?.ok || !data.plan) throw new Error(data?.error || "Couldn't build a plan right now.");
      setPlan(data.plan);
      setDraft(toDraft(data.plan));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't build a plan right now.");
    } finally {
      setGenerating(false);
    }
  }

  async function apply() {
    if (!plan || !keptTasks.length || applying) return;
    setApplying(true);
    setError(null);
    try {
      const response = await fetch("/api/plans/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: plan.title,
          runId: plan.runId,
          timeZone: browserTimeZone(),
          tasks: keptTasks.map((task) => ({
            title: task.title,
            notes: task.notes,
            priority: task.priority,
            estimateMinutes: task.estimateMinutes,
            due: task.due,
            block: task.includeBlock ? task.block : null,
            subtasks: task.subtasks.filter((sub) => sub.include).map((sub) => ({ title: sub.title, estimateMinutes: sub.estimateMinutes })),
          })),
        }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; actionId?: string; summary?: string; error?: string } | null;
      if (!response.ok || !data?.ok || !data.actionId) throw new Error(data?.error || "Couldn't save the plan.");
      setApplied({ actionId: data.actionId, summary: data.summary || "Plan added.", undone: false });
      setPlan(null);
      setDraft([]);
      setCalendarKey((key) => key + 1);
      window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      toast.success("Plan added to your tasks and calendar.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the plan.");
    } finally {
      setApplying(false);
    }
  }

  async function undo() {
    if (!applied || undoing) return;
    setUndoing(true);
    try {
      const response = await fetch(`/api/assistant/actions/${applied.actionId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "undo" }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't undo that.");
      setApplied({ ...applied, undone: true });
      setCalendarKey((key) => key + 1);
      window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      toast.success("Plan removed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't undo that.");
    } finally {
      setUndoing(false);
    }
  }

  function updateTask(key: string, patch: Partial<DraftTask>) {
    setDraft((current) => current.map((task) => (task.key === key ? { ...task, ...patch } : task)));
  }

  function updateSubtask(taskKey: string, subKey: string, patch: Partial<DraftSubtask>) {
    setDraft((current) => current.map((task) => (
      task.key === taskKey ? { ...task, subtasks: task.subtasks.map((sub) => (sub.key === subKey ? { ...sub, ...patch } : sub)) } : task
    )));
  }

  return (
    <div className="grid gap-5">
      <section className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm md:p-6">
        <h2 className="text-xl font-semibold text-slate-950">Build a plan from your calendar</h2>
        <p className="mt-1 text-sm text-slate-600">Describe the goal. Mate-E breaks it into tasks and books work time in the free gaps of your calendar. You review everything before it’s added.</p>

        <div className="mt-5 grid gap-4">
          <label className="block text-sm font-medium text-slate-800">
            What do you want to get done?
            <textarea
              value={objective}
              onChange={(event) => setObjective(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void generate();
              }}
              placeholder="e.g. Launch the spring landscaping promo by the end of the month"
              className="mt-2 min-h-[110px] w-full rounded-[1.25rem] border border-slate-300 px-4 py-3 text-base text-slate-900 outline-none focus:border-slate-900"
            />
          </label>

          <div className="flex flex-wrap items-end gap-3">
            <label className="block text-sm font-medium text-slate-800">
              Deadline <span className="font-normal text-slate-500">(optional)</span>
              <input
                type="date"
                value={deadline}
                onChange={(event) => setDeadline(event.target.value)}
                className="mt-2 block rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
              />
            </label>
            <button
              type="button"
              onClick={() => setShowNotes((current) => !current)}
              className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
            >
              {showNotes ? "Hide notes" : "Add notes"}
            </button>
          </div>

          {showNotes ? (
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Constraints, what's already done, people involved…"
              className="min-h-[96px] w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
            />
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void generate()}
              disabled={!objective.trim() || generating}
              className="rounded-full bg-slate-950 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600"
            >
              {generating ? "Planning around your calendar…" : plan ? "Rebuild plan" : "Build plan"}
            </button>
            {error ? <p className="text-sm text-rose-700">{error}</p> : null}
          </div>
        </div>

        {applied ? (
          <div className={applied.undone ? "mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4" : "mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4"}>
            <p className="text-sm font-medium text-slate-900">{applied.undone ? "Plan removed. Nothing from it is left on your calendar or task list." : applied.summary}</p>
            {applied.undone ? null : (
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href="/app/workspace" className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
                  Start on the Do page
                </Link>
                <button
                  type="button"
                  onClick={() => void undo()}
                  disabled={undoing}
                  className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-60"
                >
                  {undoing ? "Undoing…" : "Undo"}
                </button>
              </div>
            )}
          </div>
        ) : null}

        {plan ? (
          <div className="mt-6 rounded-[1.5rem] border border-cyan-200 bg-cyan-50/50 p-4 md:p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-800">Review your plan</p>
            <h3 className="mt-1 text-lg font-semibold text-slate-950">{plan.title}</h3>
            {plan.summary ? <p className="mt-1 text-sm leading-6 text-slate-700">{plan.summary}</p> : null}
            <p className="mt-2 text-xs text-slate-500">Edit anything, untick what you don’t want, then add it.</p>

            <ol className="mt-4 space-y-3">
              {draft.map((task, index) => (
                <li key={task.key} className={task.include ? "rounded-2xl border border-slate-200 bg-white p-3" : "rounded-2xl border border-slate-200 bg-white/50 p-3 opacity-60"}>
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={task.include}
                      onChange={(event) => updateTask(task.key, { include: event.target.checked })}
                      aria-label={`Include ${task.title}`}
                      className="mt-2.5 h-4 w-4 shrink-0 accent-slate-900"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-400">{index + 1}</span>
                        <input
                          value={task.title}
                          onChange={(event) => updateTask(task.key, { title: event.target.value })}
                          className="w-full rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold text-slate-950 outline-none hover:border-slate-200 focus:border-slate-400"
                        />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 pl-5 text-xs text-slate-600">
                        <label className="flex items-center gap-1">
                          Due
                          <input
                            type="date"
                            value={task.due ?? ""}
                            onChange={(event) => updateTask(task.key, { due: event.target.value || null })}
                            className="rounded-md border border-slate-200 px-1.5 py-0.5 text-xs text-slate-800"
                          />
                        </label>
                        {formatMinutes(task.estimateMinutes) ? <span className="rounded-full bg-slate-100 px-2 py-0.5">~{formatMinutes(task.estimateMinutes)}</span> : null}
                        <span className={task.priority === 1 ? "rounded-full bg-rose-50 px-2 py-0.5 text-rose-700" : "rounded-full bg-slate-100 px-2 py-0.5"}>{PRIORITY_LABEL[task.priority]}</span>
                      </div>
                      {task.block ? (
                        <label className="mt-2 flex items-center gap-2 pl-5 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={task.includeBlock}
                            disabled={!task.include}
                            onChange={(event) => updateTask(task.key, { includeBlock: event.target.checked })}
                            className="h-3.5 w-3.5 accent-cyan-700"
                          />
                          Block time: <span className="font-medium text-slate-900">{formatBlock(task.block)}</span>
                        </label>
                      ) : (
                        <p className="mt-2 pl-5 text-xs text-slate-500">No free slot found before the due date. You can schedule it later.</p>
                      )}
                      {task.subtasks.length ? (
                        <ul className="mt-2 space-y-1 border-l border-slate-200 pl-4 ml-5">
                          {task.subtasks.map((sub) => (
                            <li key={sub.key} className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={sub.include}
                                disabled={!task.include}
                                onChange={(event) => updateSubtask(task.key, sub.key, { include: event.target.checked })}
                                aria-label={`Include ${sub.title}`}
                                className="h-3.5 w-3.5 accent-slate-900"
                              />
                              <input
                                value={sub.title}
                                onChange={(event) => updateSubtask(task.key, sub.key, { title: event.target.value })}
                                className="w-full rounded-md border border-transparent bg-transparent px-1 py-0.5 text-sm text-slate-800 outline-none hover:border-slate-200 focus:border-slate-400"
                              />
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void apply()}
                disabled={!keptTasks.length || applying}
                className="rounded-full bg-slate-950 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600"
              >
                {applying
                  ? "Adding…"
                  : `Add ${keptTasks.length} task${keptTasks.length === 1 ? "" : "s"}${keptBlocks ? ` and ${keptBlocks} time block${keptBlocks === 1 ? "" : "s"}` : ""}`}
              </button>
              <button
                type="button"
                onClick={() => { setPlan(null); setDraft([]); }}
                className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
              >
                Discard
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <WorkspaceCalendarFoundation key={calendarKey} />
    </div>
  );
}
