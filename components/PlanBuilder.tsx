"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { LogoMark } from "@/components/AnimatedLogo";
import SectionIcon from "@/components/SectionIcon";
import WorkspaceCalendarFoundation from "@/components/WorkspaceCalendarFoundation";
import type { ScheduleDraft, SchedulePrefill } from "@/components/CalendarPlanningAssistant";
import { clearHandoffDraft, readHandoffDraft } from "@/components/HandoffSheet";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import type { PlanProposal, PlanTask } from "@/lib/plans";

/**
 * Plan page: pick a task in the current project (switch projects with the project switcher)
 * or name a new one, and
 * Mate-E drafts the steps toward a goal and books each as an event in your free time. Everything in the draft can
 * be edited, reordered, removed or added to, or Mate-E can be asked to change it. Nothing is
 * saved until "Add to …", and the whole plan can be undone in one click.
 */

type DraftTask = Omit<PlanTask, "block"> & {
  showNotes: boolean;
  /** Editable block fields; empty date means no block. */
  blockDate: string;
  blockStart: string;
  blockEnd: string;
  includeBlock: boolean;
  /** Mate-E looked and found no free time for it. */
  noSlot?: boolean;
};
type Applied = { actionId: string; summary: string; undone: boolean };
type TaskOption = { id: string; title: string; dueAt: string | null; stepCount: number };

const NEW_TASK = "__new_task__";
const ESTIMATES = [15, 30, 45, 60, 90, 120, 180, 240, 360, 480];

let keySeed = 0;
const newKey = (prefix: string) => `${prefix}-new-${Date.now().toString(36)}-${keySeed++}`;

function toDraft(plan: PlanProposal): DraftTask[] {
  return plan.tasks.map((task) => ({
    key: task.key,
    title: task.title,
    notes: task.notes,
    priority: task.priority,
    estimateMinutes: task.estimateMinutes,
    due: task.due,
    subtasks: task.subtasks,
    showNotes: false,
    blockDate: task.block ? task.block.start.slice(0, 10) : "",
    blockStart: task.block ? task.block.start.slice(11, 16) : "09:00",
    blockEnd: task.block ? task.block.end.slice(11, 16) : "10:00",
    includeBlock: Boolean(task.block),
    noSlot: Boolean(task.noSlot),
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
  if (!minutes) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
}

function toMinutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function fromMinutes(total: number) {
  const clamped = Math.min(Math.max(total, 0), 23 * 60 + 59);
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

/** A due date or deadline as "YYYY-MM-DDTHH:mm" for comparing: a bare date means end of day. */
function dueLimit(due: string | null) {
  if (!due) return null;
  return due.length > 10 ? due.slice(0, 16) : `${due}T23:59`;
}

/** "Fri, Dec 18" or "Fri, Dec 18, 3:00 PM". */
function describeDue(due: string) {
  const [date, time] = splitDue(due);
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = time ? time.split(":").map(Number) : [12, 0];
  const value = new Date(y, m - 1, d, h, mi);
  return new Intl.DateTimeFormat(undefined, time
    ? { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }
    : { weekday: "short", month: "short", day: "numeric" }).format(value);
}

function splitDue(due: string | null): [string, string] {
  if (!due) return ["", ""];
  return [due.slice(0, 10), due.length > 10 ? due.slice(11, 16) : ""];
}

function joinDue(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  return /^\d{2}:\d{2}$/.test(time) ? `${date}T${time}` : date;
}

/** Whichever of a step's due date and the plan deadline comes first. */
function earlierDue(due: string | null, deadline: string) {
  if (!due) return deadline || null;
  if (!deadline) return due;
  return dueLimit(due)! <= dueLimit(deadline)! ? due : deadline;
}

function nowKey() {
  const now = new Date();
  return `${localDateKey(now)}T${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function blockProblem(task: DraftTask, deadline: string) {
  const due = dueLimit(task.due);
  const end = dueLimit(deadline || null);
  // A bare date on the deadline's day means "by the deadline", not after it.
  const sameDayNoTime = task.due?.length === 10 && task.due === deadline.slice(0, 10);
  if (due && end && due > end && !sameDayNoTime) return "This step is due after the deadline.";
  if (!task.includeBlock) return null;
  if (!task.blockDate) return "Pick a date for the event.";
  if (!task.blockStart || !task.blockEnd || toMinutes(task.blockEnd) <= toMinutes(task.blockStart)) return "The event has to end after it starts.";
  const blockEnd = `${task.blockDate}T${task.blockEnd}`;
  if (end && blockEnd > end) return `This event ends after the deadline (${describeDue(deadline)}).`;
  if (due && blockEnd > due) return `This event ends after the step is due (${describeDue(task.due!)}).`;
  if (`${task.blockDate}T${task.blockStart}` < nowKey()) return "This event is in the past.";
  return null;
}

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function today() {
  return localDateKey(new Date());
}

const PRIORITY_LABEL: Record<number, string> = { 1: "High", 2: "Normal", 3: "Low" };

export default function PlanBuilder({ initialObjective = "", initialNotes = "", initialDeadline = "", autoStart = false, focusTaskId = "", handoffDraftId = "" }: {
  /** A draft made from the Do conversation (sessionStorage id): fill in and build. */
  handoffDraftId?: string;
  /** A task to open ready to schedule (the Plan link on a task). */
  focusTaskId?: string;
  initialObjective?: string;
  initialNotes?: string;
  initialDeadline?: string;
  /** Build the plan right away (arriving from the command bar with a task). */
  autoStart?: boolean;
}) {
  const [objective, setObjective] = useState(initialObjective);
  const [notes, setNotes] = useState(initialNotes);
  const [showNotes, setShowNotes] = useState(Boolean(initialNotes));
  // The deadline is a date and an optional time of day ("" means end of that day).
  const [deadlineDate, setDeadlineDate] = useState(splitDue(initialDeadline)[0]);
  const [deadlineTime, setDeadlineTime] = useState(splitDue(initialDeadline)[1]);
  const deadline = joinDue(deadlineDate, deadlineTime);
  function setDeadline(value: string) {
    const [date, time] = splitDue(value || null);
    setDeadlineDate(date);
    setDeadlineTime(time);
  }
  // Plans are built for one task in the current project: an open task, or a new one.
  const [projectTasks, setProjectTasks] = useState<TaskOption[] | null>(null);
  const [taskChoice, setTaskChoice] = useState(focusTaskId || (initialObjective ? NEW_TASK : ""));
  const [tasksVersion, setTasksVersion] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [plan, setPlan] = useState<PlanProposal | null>(null);
  const [planTitle, setPlanTitle] = useState("");
  const [draft, setDraft] = useState<DraftTask[]>([]);
  const [revision, setRevision] = useState("");
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState<Applied | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booking, setBooking] = useState<Set<string>>(() => new Set());
  const draftRef = useRef<DraftTask[]>([]);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  // Remount the calendar after changes so it reloads its events.
  const [calendarKey, setCalendarKey] = useState(0);

  // Two ways to put a goal on the calendar: one event ("schedule", the usual need) or a
  // step-by-step plan ("build"). Links that ask for a plan open on "build".
  const [mode, setMode] = useState<"schedule" | "build">(focusTaskId || initialObjective || handoffDraftId ? "build" : "schedule");
  const [schedulePrefill, setSchedulePrefill] = useState<SchedulePrefill | null>(null);
  const scheduleDraftRef = useRef<ScheduleDraft | null>(null);
  const onScheduleDraftChange = useCallback((value: ScheduleDraft) => {
    scheduleDraftRef.current = value;
  }, []);
  const onScheduleFocus = useCallback(() => setMode("schedule"), []);

  // Open tasks of the current project, for the task picker.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/plans/tasks", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { ok?: boolean; tasks?: TaskOption[] }) => {
        if (cancelled) return;
        const list = data.ok ? data.tasks ?? [] : [];
        setProjectTasks(list);
        setTaskChoice((current) => {
          if (current === NEW_TASK) return current;
          if (current && list.some((task) => task.id === current)) return current;
          if (current && current === focusTaskId) toast.error("That goal isn't open in this project anymore.");
          return list.length ? "" : NEW_TASK;
        });
      })
      .catch(() => {
        if (cancelled) return;
        setProjectTasks([]);
        setTaskChoice((current) => current || NEW_TASK);
      });
    return () => {
      cancelled = true;
    };
  }, [tasksVersion, focusTaskId]);

  // The task's due date is the plan's deadline unless one was set.
  const chosenTask = projectTasks?.find((task) => task.id === taskChoice) ?? null;
  useEffect(() => {
    if (!chosenTask?.dueAt) return;
    const due = new Date(chosenTask.dueAt);
    setDeadline(`${localDateKey(due)}T${String(due.getHours()).padStart(2, "0")}:${String(due.getMinutes()).padStart(2, "0")}`);
  }, [chosenTask?.id, chosenTask?.dueAt]);

  // Arriving from a task's "Plan" link: drop the parameter once used.
  useEffect(() => {
    if (!focusTaskId) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("task");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [focusTaskId]);

  // Arriving from the Do conversation: fill the form from the reviewed draft, then build.
  const [fromDo, setFromDo] = useState(false);
  const [startFromDraft, setStartFromDraft] = useState(false);
  useEffect(() => {
    if (!handoffDraftId) return;
    const handoff = readHandoffDraft(handoffDraftId);
    const url = new URL(window.location.href);
    url.searchParams.delete("draft");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    if (!handoff) return;
    clearHandoffDraft(handoffDraftId);
    setObjective(handoff.title.slice(0, 160));
    setTaskChoice(NEW_TASK);
    const noteLines = [
      handoff.summary ? handoff.summary : "",
      handoff.items.length ? `Steps discussed:\n${handoff.items.map((item) => `- ${item}`).join("\n")}` : "",
      handoff.dates.length ? `Dates:\n${handoff.dates.map((item) => `- ${item.date}: ${item.label}`).join("\n")}` : "",
      handoff.openQuestions.length ? `Open questions:\n${handoff.openQuestions.map((item) => `- ${item}`).join("\n")}` : "",
    ].filter(Boolean).join("\n\n").slice(0, 3000);
    setNotes(noteLines);
    setShowNotes(Boolean(noteLines));
    if (handoff.deadline) setDeadline(handoff.deadline);
    setFromDo(true);
    setStartFromDraft(true);
  }, [handoffDraftId]);

  useEffect(() => {
    if (!startFromDraft) return;
    setStartFromDraft(false);
    void generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once after the draft fills the form
  }, [startFromDraft]);

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current || !initialObjective.trim()) return;
    autoStarted.current = true;
    void generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on arrival
  }, []);

  const planningNewTask = taskChoice === NEW_TASK;
  const taskName = planningNewTask ? objective.trim() : chosenTask?.title ?? "";
  const canBuild = Boolean(taskName) && (planningNewTask || Boolean(chosenTask));
  const keptTasks = draft.filter((task) => task.title.trim());
  const keptBlocks = keptTasks.filter((task) => task.includeBlock).length;
  const problems = keptTasks.map((task) => blockProblem(task, deadline)).filter(Boolean);
  const canApply = keptBlocks > 0 && Boolean(taskName) && !problems.length && !booking.size;

  async function generate(change?: string) {
    if (!canBuild || generating) return;
    setGenerating(true);
    setError(null);
    setApplied(null);
    // A requested change is sent as notes alongside the current draft, so the new plan
    // starts from what the user already edited.
    const baseNotes = showNotes ? notes : "";
    const revisionNotes = change
      ? [
          baseNotes,
          "Current draft (the user may have edited it):",
          ...keptTasks.map((task) => `- ${task.title}${task.due ? ` (due ${task.due})` : ""}${task.estimateMinutes ? ` ~${task.estimateMinutes} min` : ""}`),
          `Change requested: ${change}`,
          "Keep everything the request doesn't mention.",
        ].filter(Boolean).join("\n").slice(0, 3000)
      : baseNotes;
    try {
      const response = await fetch("/api/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          objective: taskName,
          notes: revisionNotes,
          deadline: deadline || null,
          timeZone: browserTimeZone(),
          ...(planningNewTask ? { newTask: true } : { taskId: taskChoice }),
        }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; plan?: PlanProposal; error?: string } | null;
      if (!response.ok || !data?.ok || !data.plan) throw new Error(data?.error || "Couldn't build a plan right now.");
      setPlan(data.plan);
      setPlanTitle(data.plan.title);
      const nextDraft = toDraft(data.plan);
      draftRef.current = nextDraft;
      setDraft(nextDraft);
      void autoBook(nextDraft.filter((task) => !task.includeBlock).map((task) => task.key));
      setRevision("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't build a plan right now.");
    } finally {
      setGenerating(false);
    }
  }

  async function apply() {
    if (!plan || !canApply || applying) return;
    setApplying(true);
    setError(null);
    try {
      const response = await fetch("/api/plans/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: planTitle.trim() || plan.title,
          runId: plan.runId,
          timeZone: browserTimeZone(),
          goal: taskName,
          deadline: deadline || null,
          ...(planningNewTask ? { newTaskTitle: taskName, newTaskNotes: showNotes ? notes : "" } : { taskId: taskChoice }),
          tasks: keptTasks.map((task) => ({
            title: task.title,
            notes: task.notes,
            priority: task.priority,
            estimateMinutes: task.estimateMinutes,
            due: task.due,
            block: task.includeBlock ? { start: `${task.blockDate}T${task.blockStart}`, end: `${task.blockDate}T${task.blockEnd}` } : null,
          })),
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean; actionId?: string; summary?: string; error?: string;
      } | null;
      if (!response.ok || !data?.ok || !data.actionId) throw new Error(data?.error || "Couldn't save the plan.");
      setApplied({ actionId: data.actionId, summary: data.summary || "Plan added.", undone: false });
      setPlan(null);
      setDraft([]);
      if (planningNewTask) {
        setObjective("");
        setTaskChoice("");
      }
      setTasksVersion((version) => version + 1);
      setCalendarKey((key) => key + 1);
      setSchedulePrefill(null);
      window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      toast.success("Events added to your calendar. Check them off as you go.");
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
      setSchedulePrefill(null);
      window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      toast.success("Plan removed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't undo that.");
    } finally {
      setUndoing(false);
    }
  }

  /**
   * Switch between "Schedule one event" and "Build a plan". The goal and deadline come along,
   * unless the other side already has a suggestion or draft in progress.
   */
  function switchMode(next: "schedule" | "build") {
    if (next === mode) return;
    const scheduled = scheduleDraftRef.current;
    if (next === "schedule") {
      if (taskName && !scheduled?.hasProposal && scheduled?.title.trim() !== taskName) {
        setSchedulePrefill({
          title: taskName,
          taskId: planningNewTask ? null : taskChoice || null,
          ...(deadlineDate ? { deadline: deadlineDate, deadlineTime: deadlineTime || "17:00" } : {}),
          nonce: Date.now(),
        });
      }
    } else if (!plan && scheduled?.title.trim() && scheduled.title.trim() !== taskName) {
      if (scheduled.taskId && projectTasks?.some((task) => task.id === scheduled.taskId)) {
        setTaskChoice(scheduled.taskId);
      } else {
        setTaskChoice(NEW_TASK);
        setObjective(scheduled.title.trim().slice(0, 160));
      }
      if (scheduled.deadline) setDeadline(joinDue(scheduled.deadline, scheduled.deadlineTime));
    }
    setMode(next);
  }

  function updateTask(key: string, patch: Partial<DraftTask>) {
    setDraft((current) => current.map((task) => (task.key === key ? { ...task, ...patch } : task)));
  }

  function setEstimate(task: DraftTask, minutes: number | null) {
    // Keep the block in step with the estimate when it has one.
    const patch: Partial<DraftTask> = { estimateMinutes: minutes };
    if (minutes && task.includeBlock && task.blockStart) patch.blockEnd = fromMinutes(toMinutes(task.blockStart) + Math.min(minutes, 12 * 60));
    updateTask(task.key, patch);
  }

  function setBlockStart(task: DraftTask, start: string) {
    // Moving the start keeps the block's length.
    const length = Math.max(15, toMinutes(task.blockEnd) - toMinutes(task.blockStart)) || 60;
    updateTask(task.key, { blockStart: start, blockEnd: start ? fromMinutes(toMinutes(start) + length) : task.blockEnd });
  }

  /**
   * Book a free time block for each of these tasks, one after another so each one avoids
   * the blocks already in the draft. A task with no free time is left unbooked and marked.
   */
  async function autoBook(keys: string[]) {
    if (!keys.length) return;
    setBooking((current) => new Set([...current, ...keys]));
    const booked = new Map<string, { start: string; end: string }>();
    for (const key of keys) {
      const task = draftRef.current.find((item) => item.key === key);
      if (!task) continue;
      const reserved = draftRef.current
        .filter((item) => item.key !== key && item.includeBlock && item.blockDate && !booked.has(item.key))
        .map((item) => ({ start: `${item.blockDate}T${item.blockStart}`, end: `${item.blockDate}T${item.blockEnd}` }))
        .concat([...booked.values()]);
      let block: { start: string; end: string } | null = null;
      try {
        const response = await fetch("/api/plans/slot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ estimateMinutes: task.estimateMinutes, due: task.due, deadline: deadline || null, reserved, timeZone: browserTimeZone() }),
        });
        const data = (await response.json().catch(() => null)) as { ok?: boolean; block?: { start: string; end: string } | null } | null;
        block = response.ok && data?.ok ? data.block ?? null : null;
      } catch {
        block = null;
      }
      if (block) {
        booked.set(key, block);
        updateTask(key, { includeBlock: true, noSlot: false, blockDate: block.start.slice(0, 10), blockStart: block.start.slice(11, 16), blockEnd: block.end.slice(11, 16) });
      } else {
        updateTask(key, { noSlot: true });
      }
      setBooking((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  }

  function addBlock(task: DraftTask) {
    void autoBook([task.key]);
  }

  /** No free time was found: let the user place the block by hand (checked on save). */
  function pickTime(task: DraftTask) {
    const minutes = Math.min(task.estimateMinutes ?? 60, 4 * 60);
    updateTask(task.key, { includeBlock: true, noSlot: false, blockDate: today(), blockStart: "09:00", blockEnd: fromMinutes(9 * 60 + minutes) });
  }

  function moveTask(index: number, offset: number) {
    setDraft((current) => {
      const next = [...current];
      const target = index + offset;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function removeTask(key: string) {
    setDraft((current) => current.filter((task) => task.key !== key));
  }

  function addTask() {
    const task: DraftTask = {
      key: newKey("t"), title: "", notes: "", priority: 2, estimateMinutes: 60, due: deadline || null, subtasks: [],
      showNotes: false, blockDate: "", blockStart: "09:00", blockEnd: "10:00", includeBlock: false,
    };
    draftRef.current = [...draftRef.current, task];
    setDraft((current) => [...current, task]);
    void autoBook([task.key]);
  }

  const buildPanel = (
      <div>
        {fromDo ? (
          <p className="mb-3 rounded-xl bg-teal-50 px-3 py-2 text-sm text-teal-900">
            Built from your Do conversation ·{" "}
            <Link href="/do#assistant" className="font-medium underline underline-offset-2 hover:text-teal-950">View conversation</Link>
          </p>
        ) : null}
        <div className="flex items-start gap-3">
          <LogoMark busy={generating} />
          <p className="text-sm leading-6 text-slate-600">For bigger goals: Mate-E breaks the goal into steps and books each one as an event in the free gaps of your calendar. Check events off as you do them to track progress. You can change anything before it’s added.</p>
        </div>

        <div className="mt-5 grid gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block min-w-[16rem] flex-1 text-sm font-medium text-slate-800">
              Goal to plan
              <select
                value={taskChoice}
                onChange={(event) => setTaskChoice(event.target.value)}
                disabled={projectTasks === null || Boolean(plan)}
                className="mt-2 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
              >
                {projectTasks === null ? <option value={taskChoice}>Loading goals…</option> : null}
                {projectTasks?.length && !taskChoice ? <option value="">Choose a goal…</option> : null}
                {(projectTasks ?? []).map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.title}{task.dueAt ? ` · due ${new Date(task.dueAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : ""}
                  </option>
                ))}
                <option value={NEW_TASK}>+ New goal…</option>
              </select>
            </label>
          </div>

          {planningNewTask ? (
            <label className="block text-sm font-medium text-slate-800">
              New goal
              <input
                value={objective}
                onChange={(event) => setObjective(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void generate();
                }}
                disabled={Boolean(plan)}
                maxLength={160}
                placeholder="e.g. Prepare the client pitch deck"
                className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base text-slate-900 outline-none focus:border-slate-900"
              />
            </label>
          ) : chosenTask?.stepCount ? (
            <p className="text-xs text-slate-500">It already has {chosenTask.stepCount} step{chosenTask.stepCount === 1 ? "" : "s"}. Mate-E plans the rest.</p>
          ) : null}

          <div className="flex flex-wrap items-end gap-3">
            <div className="text-sm font-medium text-slate-800">
              Deadline <span className="font-normal text-slate-500">(optional)</span>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="date"
                  value={deadlineDate}
                  min={today()}
                  onChange={(event) => setDeadlineDate(event.target.value)}
                  aria-label="Deadline date"
                  className="block rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
                />
                <input
                  type="time"
                  value={deadlineTime}
                  step={900}
                  onChange={(event) => setDeadlineTime(event.target.value)}
                  disabled={!deadlineDate}
                  aria-label="Deadline time"
                  className="block rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900 disabled:bg-slate-50 disabled:text-slate-400"
                />
                {deadlineTime ? (
                  <button type="button" onClick={() => setDeadlineTime("")} className="text-xs font-normal text-slate-500 hover:text-slate-900">Any time that day</button>
                ) : deadlineDate ? (
                  <span className="text-xs font-normal text-slate-500">End of day</span>
                ) : null}
              </div>
            </div>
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
              disabled={!canBuild || generating}
              className="rounded-full bg-slate-950 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600"
            >
              {generating ? "Planning around your calendar…" : plan ? "Start over" : "Build plan"}
            </button>
            {error ? <p className="text-sm text-rose-700">{error}</p> : null}
          </div>
        </div>

        {applied ? (
          <div className={applied.undone ? "mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4" : "mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4"}>
            <p className="text-sm font-medium text-slate-900">
              {applied.undone
                ? "Plan removed. Nothing from it is left on your calendar or goals."
                : `${applied.summary}.`}
            </p>
            {applied.undone ? null : (
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href="/do" className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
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
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-800">Review and edit the steps</p>
            <h3 className="mt-1 px-1 text-lg font-semibold text-slate-950">{taskName}</h3>
            {plan.summary ? <p className="mt-1 px-1 text-sm leading-6 text-slate-700">{plan.summary}</p> : null}
            <p className="mt-2 px-1 text-xs text-slate-500">Click any text to edit it. Change dates, times and estimates, reorder or remove steps, or ask Mate-E for changes below. Each step with a time becomes an event for the goal on your calendar; steps without one aren’t added.</p>

            <ol className="mt-4 space-y-3">
              {draft.map((task, index) => {
                const problem = blockProblem(task, deadline);
                return (
                  <li key={task.key} className="rounded-2xl border border-slate-200 bg-white p-3">
                    <div className="flex items-start gap-2">
                      <div className="flex shrink-0 flex-col items-center pt-1 text-slate-400">
                        <button type="button" onClick={() => moveTask(index, -1)} disabled={index === 0} aria-label={`Move ${task.title || "step"} up`} className="rounded px-1 leading-none hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30">▲</button>
                        <span className="text-xs font-semibold">{index + 1}</span>
                        <button type="button" onClick={() => moveTask(index, 1)} disabled={index === draft.length - 1} aria-label={`Move ${task.title || "step"} down`} className="rounded px-1 leading-none hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30">▼</button>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start gap-2">
                          <input
                            value={task.title}
                            onChange={(event) => updateTask(task.key, { title: event.target.value })}
                            placeholder="Step"
                            autoFocus={!task.title && task.key.includes("-new-")}
                            className="w-full rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold text-slate-950 outline-none hover:border-slate-200 focus:border-slate-400"
                          />
                          <button type="button" onClick={() => removeTask(task.key)} aria-label={`Remove ${task.title || "step"}`} title="Remove step" className="shrink-0 rounded-full px-2 py-1 text-sm text-slate-400 hover:bg-rose-50 hover:text-rose-700">✕</button>
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1.5 text-xs text-slate-600">
                          <label className="flex items-center gap-1">
                            Due
                            <input type="date" value={splitDue(task.due)[0]} max={deadlineDate || undefined} onChange={(event) => updateTask(task.key, { due: joinDue(event.target.value, splitDue(task.due)[1]) || null })} aria-label="Step due date" className={smallInput} />
                            <input type="time" value={splitDue(task.due)[1]} step={900} disabled={!task.due} onChange={(event) => updateTask(task.key, { due: joinDue(splitDue(task.due)[0], event.target.value) || null })} aria-label="Step due time" className={smallInput} />
                          </label>
                          <label className="flex items-center gap-1">
                            Takes
                            <select value={task.estimateMinutes ?? ""} onChange={(event) => setEstimate(task, event.target.value ? Number(event.target.value) : null)} className={smallInput}>
                              <option value="">Not sure</option>
                              {[...new Set([...ESTIMATES, ...(task.estimateMinutes ? [task.estimateMinutes] : [])])].sort((a, b) => a - b).map((minutes) => (
                                <option key={minutes} value={minutes}>{formatMinutes(minutes)}</option>
                              ))}
                            </select>
                          </label>
                          <label className="flex items-center gap-1">
                            Priority
                            <select value={task.priority} onChange={(event) => updateTask(task.key, { priority: Number(event.target.value) as 1 | 2 | 3 })} className={`${smallInput} ${task.priority === 1 ? "text-rose-700" : ""}`}>
                              {[1, 2, 3].map((value) => <option key={value} value={value}>{PRIORITY_LABEL[value]}</option>)}
                            </select>
                          </label>
                          <button type="button" onClick={() => updateTask(task.key, { showNotes: !task.showNotes })} className="font-medium text-slate-500 hover:text-slate-900">
                            {task.showNotes ? "Hide notes" : task.notes ? "Notes ✓" : "+ Notes"}
                          </button>
                        </div>

                        {task.showNotes ? (
                          <textarea
                            value={task.notes}
                            onChange={(event) => updateTask(task.key, { notes: event.target.value })}
                            placeholder="Details, links, what done looks like…"
                            className="mx-1.5 mt-2 block min-h-16 w-[calc(100%-0.75rem)] rounded-lg border border-slate-200 px-2 py-1.5 text-sm text-slate-800 outline-none focus:border-slate-400"
                          />
                        ) : null}

                        <div className="mt-2 px-1.5">
                          {booking.has(task.key) ? (
                            <p className="text-xs text-cyan-800">Finding a free time on your calendar…</p>
                          ) : task.includeBlock ? (
                            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-cyan-50 px-2 py-1.5 text-xs text-cyan-950">
                              <span className="font-medium">Event</span>
                              <input type="date" value={task.blockDate} onChange={(event) => updateTask(task.key, { blockDate: event.target.value })} aria-label="Event date" className={smallInput} />
                              <input type="time" value={task.blockStart} step={900} onChange={(event) => setBlockStart(task, event.target.value)} aria-label="Event start" className={smallInput} />
                              <span>to</span>
                              <input type="time" value={task.blockEnd} step={900} onChange={(event) => updateTask(task.key, { blockEnd: event.target.value })} aria-label="Event end" className={smallInput} />
                              {!problem && task.blockStart && task.blockEnd ? <span className="text-cyan-800">({formatMinutes(toMinutes(task.blockEnd) - toMinutes(task.blockStart))})</span> : null}
                              <button type="button" onClick={() => updateTask(task.key, { includeBlock: false })} className="ml-auto rounded-full px-2 py-0.5 font-medium text-cyan-900 hover:bg-cyan-100">Don’t book</button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              {task.noSlot ? (
                                <span className="text-amber-800">
                                  {earlierDue(task.due, deadline) ? `No free time before ${describeDue(earlierDue(task.due, deadline)!)}.` : "No free time in the next 60 days."} Free up time, move the due date, or pick a time yourself.
                                </span>
                              ) : null}
                              <button type="button" onClick={() => addBlock(task)} className="font-medium text-cyan-800 hover:text-cyan-950">
                                {task.noSlot ? "Try again" : "+ Book an event"}
                              </button>
                              {task.noSlot ? (
                                <button type="button" onClick={() => pickTime(task)} className="font-medium text-slate-600 hover:text-slate-900">Pick a time</button>
                              ) : null}
                            </div>
                          )}
                          {problem ? <p className="mt-1 text-xs text-rose-700">{problem}</p> : null}
                        </div>

                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            {draft.length < 10 ? (
              <button type="button" onClick={addTask} className="mt-3 w-full rounded-2xl border border-dashed border-slate-300 bg-white/60 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-white">
                + Add a step
              </button>
            ) : null}

            <div className="mt-4 rounded-2xl border border-teal-200 bg-white p-3">
              <p className="text-sm font-medium text-slate-900">Want Mate-E to change something?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <input
                  value={revision}
                  onChange={(event) => setRevision(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && revision.trim()) void generate(revision.trim());
                  }}
                  placeholder="e.g. fewer steps, add a review step, nothing on weekends"
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-500"
                />
                <button
                  type="button"
                  onClick={() => void generate(revision.trim())}
                  disabled={!revision.trim() || generating}
                  className="rounded-full bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {generating ? "Revising…" : "Revise plan"}
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">Mate-E rebuilds the plan from your edits plus this request.</p>
            </div>

            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-3">
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void apply()}
                  disabled={!canApply || applying}
                  className="rounded-full bg-slate-950 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600"
                >
                  {applying
                    ? "Adding…"
                    : `Add ${keptBlocks} event${keptBlocks === 1 ? "" : "s"} to the calendar`}
                </button>
                <button
                  type="button"
                  onClick={() => { setPlan(null); setDraft([]); }}
                  className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
                >
                  Discard
                </button>
                {problems.length ? <p className="text-xs text-rose-700">Fix the event marked above first.</p> : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>
  );

  const tabs = [
    { id: "schedule" as const, label: "Schedule one event", hint: "Find time for a single piece of work" },
    { id: "build" as const, label: "Build a step-by-step plan", hint: "Break a bigger goal into booked steps" },
  ];

  return (
    <div className="grid gap-5">
      <WorkspaceCalendarFoundation
        key={calendarKey}
        schedulePrefill={schedulePrefill}
        onScheduleDraftChange={onScheduleDraftChange}
        onScheduleFocus={onScheduleFocus}
        renderPlanner={(scheduleAssistant) => (
          <section aria-label="Put a goal on your calendar" className="ai-card rounded-[2rem] border border-teal-200 bg-white p-5 shadow-sm md:p-6">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-teal-800"><SectionIcon name="calendar" />Plan with Mate-E</p>
                <h2 className="mt-2 text-xl font-semibold text-slate-950">Put a goal on your calendar</h2>
              </div>
              <p className="text-xs text-slate-500">Switch any time. Your goal and deadline come with you.</p>
            </div>
            <div role="tablist" aria-label="How to plan" className="mt-4 grid gap-1.5 rounded-2xl bg-slate-100 p-1.5 sm:grid-cols-2">
              {tabs.map((tab) => {
                const active = mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`plan-tab-${tab.id}`}
                    aria-selected={active}
                    aria-controls={`plan-panel-${tab.id}`}
                    onClick={() => switchMode(tab.id)}
                    className={`rounded-xl px-4 py-2.5 text-left transition ${active ? "bg-white shadow-sm ring-1 ring-teal-200" : "hover:bg-white/60"}`}
                  >
                    <span className={`block text-sm font-semibold ${active ? "text-teal-900" : "text-slate-700"}`}>{tab.label}</span>
                    <span className="block text-xs text-slate-500">{tab.hint}</span>
                  </button>
                );
              })}
            </div>
            <div role="tabpanel" id="plan-panel-schedule" aria-labelledby="plan-tab-schedule" hidden={mode !== "schedule"} className="mt-5">
              {scheduleAssistant}
            </div>
            <div role="tabpanel" id="plan-panel-build" aria-labelledby="plan-tab-build" hidden={mode !== "build"} className="mt-5">
              {buildPanel}
            </div>
          </section>
        )}
      />
    </div>
  );
}

const smallInput = "rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-xs text-slate-800 outline-none focus:border-slate-400";
