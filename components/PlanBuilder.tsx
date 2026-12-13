"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import WorkspaceCalendarFoundation from "@/components/WorkspaceCalendarFoundation";
import { clearHandoffDraft, readHandoffDraft } from "@/components/HandoffSheet";
import { TASKS_CHANGED_EVENT } from "@/components/TaskListCard";
import { clearLocalProjectState } from "@/lib/workspaceContext";
import type { PlanProposal, PlanTask } from "@/lib/plans";

/**
 * Plan page: describe a goal, pick the project it belongs to (or name a new one), and
 * Mate-E drafts tasks and books work blocks in your free time. Everything in the draft can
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
type Applied = { actionId: string; summary: string; undone: boolean; project: { id: string; title: string; active: boolean; created: boolean } };
type ProjectOption = { id: string; title: string; active: boolean };
type TaskOption = { id: string; title: string; dueAt: string | null; stepCount: number };

const NEW_PROJECT = "__new__";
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

function blockProblem(task: DraftTask) {
  if (!task.includeBlock) return null;
  if (!task.blockDate) return "Pick a date for the time block.";
  if (!task.blockStart || !task.blockEnd || toMinutes(task.blockEnd) <= toMinutes(task.blockStart)) return "The block has to end after it starts.";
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
  const [deadline, setDeadline] = useState(/^\d{4}-\d{2}-\d{2}$/.test(initialDeadline) ? initialDeadline : "");
  const [projects, setProjects] = useState<ProjectOption[] | null>(null);
  const [projectChoice, setProjectChoice] = useState("");
  const [newProjectTitle, setNewProjectTitle] = useState("");
  // Plans are built for one task: an open task in the project, or a new one typed here.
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
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booking, setBooking] = useState<Set<string>>(() => new Set());
  const draftRef = useRef<DraftTask[]>([]);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  // Remount the calendar after changes so it reloads its events.
  const [calendarKey, setCalendarKey] = useState(0);

  useEffect(() => {
    void fetch("/api/projects", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { ok?: boolean; projects?: ProjectOption[] }) => {
        if (!data.ok || !data.projects) return;
        setProjects(data.projects);
        setProjectChoice((current) => current || data.projects!.find((project) => project.active)?.id || data.projects![0]?.id || NEW_PROJECT);
      })
      .catch(() => setProjects([]));
  }, []);

  // Open tasks of the chosen project, for the task picker.
  useEffect(() => {
    if (!projectChoice || projectChoice === NEW_PROJECT) {
      setProjectTasks([]);
      setTaskChoice((current) => (current && current !== NEW_TASK ? NEW_TASK : current || NEW_TASK));
      return;
    }
    let cancelled = false;
    setProjectTasks(null);
    fetch(`/api/plans/tasks?projectId=${encodeURIComponent(projectChoice)}`, { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { ok?: boolean; tasks?: TaskOption[] }) => {
        if (cancelled) return;
        const list = data.ok ? data.tasks ?? [] : [];
        setProjectTasks(list);
        setTaskChoice((current) => {
          if (current === NEW_TASK) return current;
          if (current && list.some((task) => task.id === current)) return current;
          if (current && current === focusTaskId) toast.error("That task isn't open in this project anymore.");
          return list.length ? "" : NEW_TASK;
        });
      })
      .catch(() => !cancelled && setProjectTasks([]));
    return () => {
      cancelled = true;
    };
  }, [projectChoice, tasksVersion, focusTaskId]);

  // The task's due date is the plan's deadline unless one was set.
  const chosenTask = projectTasks?.find((task) => task.id === taskChoice) ?? null;
  useEffect(() => {
    if (chosenTask?.dueAt) setDeadline(localDateKey(new Date(chosenTask.dueAt)));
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
    setProjectChoice(handoff.projectId);
    setFromDo(true);
    setStartFromDraft(true);
  }, [handoffDraftId]);

  useEffect(() => {
    if (!startFromDraft || projects === null) return;
    setStartFromDraft(false);
    void generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once after the draft fills the form
  }, [startFromDraft, projects]);

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current || !initialObjective.trim()) return;
    autoStarted.current = true;
    void generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on arrival
  }, []);

  const creatingProject = projectChoice === NEW_PROJECT;
  const targetName = creatingProject ? newProjectTitle.trim() || "a new project" : projects?.find((project) => project.id === projectChoice)?.title || "this project";
  const planningNewTask = taskChoice === NEW_TASK;
  const taskName = planningNewTask ? objective.trim() : chosenTask?.title ?? "";
  const canBuild = Boolean(taskName) && (planningNewTask || Boolean(chosenTask));
  const keptTasks = draft.filter((task) => task.title.trim());
  const keptBlocks = keptTasks.filter((task) => task.includeBlock).length;
  const problems = keptTasks.map(blockProblem).filter(Boolean);
  const canApply = keptTasks.length > 0 && Boolean(taskName) && !problems.length && !booking.size && !(creatingProject && !newProjectTitle.trim());

  function projectFields(forPreview = false) {
    if (creatingProject) return { newProjectTitle: newProjectTitle.trim() || (forPreview ? "New project" : "") };
    return projectChoice ? { projectId: projectChoice } : {};
  }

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
          ...projectFields(true),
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
      if (creatingProject && !newProjectTitle.trim()) setNewProjectTitle(data.plan.title);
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
          ...projectFields(),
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
        project?: Applied["project"];
      } | null;
      if (!response.ok || !data?.ok || !data.actionId || !data.project) throw new Error(data?.error || "Couldn't save the plan.");
      setApplied({ actionId: data.actionId, summary: data.summary || "Plan added.", undone: false, project: data.project });
      if (data.project.created) {
        setProjects((current) => [...(current ?? []), { id: data.project!.id, title: data.project!.title, active: false }]);
        setProjectChoice(data.project.id);
        setNewProjectTitle("");
      }
      setPlan(null);
      setDraft([]);
      if (planningNewTask) {
        setObjective("");
        setTaskChoice("");
      }
      setTasksVersion((version) => version + 1);
      setCalendarKey((key) => key + 1);
      window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      toast.success(`Plan added to ${data.project.title}.`);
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
      if (applied.project.created) {
        setProjects((current) => (current ?? []).filter((project) => project.id !== applied.project.id));
        setProjectChoice((current) => (current === applied.project.id ? projects?.find((project) => project.active)?.id || NEW_PROJECT : current));
      }
      setCalendarKey((key) => key + 1);
      window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      toast.success("Plan removed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't undo that.");
    } finally {
      setUndoing(false);
    }
  }

  async function switchToProject() {
    if (!applied || switching) return;
    setSwitching(true);
    try {
      const response = await fetch(`/api/projects/${applied.project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: true }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't switch projects.");
      clearLocalProjectState();
      window.location.assign("/app/workspace");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't switch projects.");
      setSwitching(false);
    }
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
  async function autoBook(keys: string[], fallbackToDefault = false) {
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
          body: JSON.stringify({ estimateMinutes: task.estimateMinutes, due: task.due, reserved, timeZone: browserTimeZone(), ...projectFields(true) }),
        });
        const data = (await response.json().catch(() => null)) as { ok?: boolean; block?: { start: string; end: string } | null } | null;
        block = response.ok && data?.ok ? data.block ?? null : null;
      } catch {
        block = null;
      }
      if (block) {
        booked.set(key, block);
        updateTask(key, { includeBlock: true, noSlot: false, blockDate: block.start.slice(0, 10), blockStart: block.start.slice(11, 16), blockEnd: block.end.slice(11, 16) });
      } else if (fallbackToDefault) {
        const minutes = Math.min(task.estimateMinutes ?? 60, 4 * 60);
        updateTask(key, { includeBlock: true, noSlot: false, blockDate: task.blockDate || task.due || today(), blockStart: "09:00", blockEnd: fromMinutes(9 * 60 + minutes) });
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
    void autoBook([task.key], true);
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

  const projectPicker = (
    <div className="flex flex-wrap items-end gap-2">
      <label className="block text-sm font-medium text-slate-800">
        Project
        <select
          value={projectChoice}
          onChange={(event) => setProjectChoice(event.target.value)}
          disabled={projects === null}
          className="mt-2 block max-w-[16rem] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
        >
          {projects === null ? <option value="">Loading…</option> : null}
          {(projects ?? []).map((project) => (
            <option key={project.id} value={project.id}>{project.title}{project.active ? " (current)" : ""}</option>
          ))}
          <option value={NEW_PROJECT}>+ New project…</option>
        </select>
      </label>
      {creatingProject ? (
        <label className="block text-sm font-medium text-slate-800">
          New project name
          <input
            value={newProjectTitle}
            onChange={(event) => setNewProjectTitle(event.target.value)}
            placeholder={plan ? "Name the project" : "Optional: Mate-E can name it"}
            maxLength={160}
            className="mt-2 block w-64 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
          />
        </label>
      ) : null}
    </div>
  );

  return (
    <div className="grid gap-5">
      <section className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm md:p-6">
        {fromDo ? (
          <p className="mb-3 rounded-xl bg-violet-50 px-3 py-2 text-sm text-violet-900">
            Built from your Do conversation ·{" "}
            <Link href="/app/workspace#assistant" className="font-medium underline underline-offset-2 hover:text-violet-950">View conversation</Link>
          </p>
        ) : null}
        <h2 className="text-xl font-semibold text-slate-950">Build a plan from your calendar</h2>
        <p className="mt-1 text-sm text-slate-600">Pick a task, or name a new one. Mate-E breaks it into steps and books time for them in the free gaps of your calendar. You can change anything before it’s added.</p>

        <div className="mt-5 grid gap-4">
          <div className="flex flex-wrap items-end gap-3">
            {plan ? null : projectPicker}
            <label className="block min-w-[16rem] flex-1 text-sm font-medium text-slate-800">
              Task to plan
              <select
                value={taskChoice}
                onChange={(event) => setTaskChoice(event.target.value)}
                disabled={projectTasks === null || Boolean(plan)}
                className="mt-2 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
              >
                {projectTasks === null ? <option value={taskChoice}>Loading tasks…</option> : null}
                {projectTasks?.length && !taskChoice ? <option value="">Choose a task…</option> : null}
                {(projectTasks ?? []).map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.title}{task.dueAt ? ` · due ${new Date(task.dueAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : ""}
                  </option>
                ))}
                <option value={NEW_TASK}>+ New task…</option>
              </select>
            </label>
          </div>

          {planningNewTask ? (
            <label className="block text-sm font-medium text-slate-800">
              New task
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
                ? `Plan removed. Nothing from it is left on your calendar or task list${applied.project.created ? `, and the new project ${applied.project.title} was removed` : ""}.`
                : `${applied.summary}, in ${applied.project.created ? "the new project " : ""}${applied.project.title}.`}
            </p>
            {applied.undone ? null : (
              <div className="mt-3 flex flex-wrap gap-2">
                {applied.project.active ? (
                  <Link href="/app/workspace" className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
                    Start on the Do page
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => void switchToProject()}
                    disabled={switching}
                    className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {switching ? "Opening…" : `Open ${applied.project.title}`}
                  </button>
                )}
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
            <p className="mt-2 px-1 text-xs text-slate-500">Click any text to edit it. Change dates, times and estimates, reorder or remove steps, or ask Mate-E for changes below. Steps are saved under the task.</p>

            <ol className="mt-4 space-y-3">
              {draft.map((task, index) => {
                const problem = blockProblem(task);
                return (
                  <li key={task.key} className="rounded-2xl border border-slate-200 bg-white p-3">
                    <div className="flex items-start gap-2">
                      <div className="flex shrink-0 flex-col items-center pt-1 text-slate-400">
                        <button type="button" onClick={() => moveTask(index, -1)} disabled={index === 0} aria-label={`Move ${task.title || "task"} up`} className="rounded px-1 leading-none hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30">▲</button>
                        <span className="text-xs font-semibold">{index + 1}</span>
                        <button type="button" onClick={() => moveTask(index, 1)} disabled={index === draft.length - 1} aria-label={`Move ${task.title || "task"} down`} className="rounded px-1 leading-none hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30">▼</button>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start gap-2">
                          <input
                            value={task.title}
                            onChange={(event) => updateTask(task.key, { title: event.target.value })}
                            placeholder="Task name"
                            autoFocus={!task.title && task.key.includes("-new-")}
                            className="w-full rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold text-slate-950 outline-none hover:border-slate-200 focus:border-slate-400"
                          />
                          <button type="button" onClick={() => removeTask(task.key)} aria-label={`Remove ${task.title || "task"}`} title="Remove task" className="shrink-0 rounded-full px-2 py-1 text-sm text-slate-400 hover:bg-rose-50 hover:text-rose-700">✕</button>
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1.5 text-xs text-slate-600">
                          <label className="flex items-center gap-1">
                            Due
                            <input type="date" value={task.due ?? ""} onChange={(event) => updateTask(task.key, { due: event.target.value || null })} className={smallInput} />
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
                              <span className="font-medium">Time block</span>
                              <input type="date" value={task.blockDate} onChange={(event) => updateTask(task.key, { blockDate: event.target.value })} aria-label="Block date" className={smallInput} />
                              <input type="time" value={task.blockStart} step={900} onChange={(event) => setBlockStart(task, event.target.value)} aria-label="Block start" className={smallInput} />
                              <span>to</span>
                              <input type="time" value={task.blockEnd} step={900} onChange={(event) => updateTask(task.key, { blockEnd: event.target.value })} aria-label="Block end" className={smallInput} />
                              {!problem && task.blockStart && task.blockEnd ? <span className="text-cyan-800">({formatMinutes(toMinutes(task.blockEnd) - toMinutes(task.blockStart))})</span> : null}
                              <button type="button" onClick={() => updateTask(task.key, { includeBlock: false })} className="ml-auto rounded-full px-2 py-0.5 font-medium text-cyan-900 hover:bg-cyan-100">Don’t book</button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              {task.noSlot ? <span className="text-slate-500">No free time found in the next 60 days.</span> : null}
                              <button type="button" onClick={() => addBlock(task)} className="font-medium text-cyan-800 hover:text-cyan-950">
                                + Book time on the calendar
                              </button>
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

            <div className="mt-4 rounded-2xl border border-violet-200 bg-white p-3">
              <p className="text-sm font-medium text-slate-900">Want Mate-E to change something?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <input
                  value={revision}
                  onChange={(event) => setRevision(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && revision.trim()) void generate(revision.trim());
                  }}
                  placeholder="e.g. fewer steps, add a review step, nothing on weekends"
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-violet-500"
                />
                <button
                  type="button"
                  onClick={() => void generate(revision.trim())}
                  disabled={!revision.trim() || generating}
                  className="rounded-full bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800 disabled:opacity-50"
                >
                  {generating ? "Revising…" : "Revise plan"}
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">Mate-E rebuilds the plan from your edits plus this request.</p>
            </div>

            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-3">
              {projectPicker}
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void apply()}
                  disabled={!canApply || applying}
                  className="rounded-full bg-slate-950 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600"
                >
                  {applying
                    ? "Adding…"
                    : `Add ${keptTasks.length} step${keptTasks.length === 1 ? "" : "s"}${keptBlocks ? ` and ${keptBlocks} time block${keptBlocks === 1 ? "" : "s"}` : ""}${creatingProject ? ` to ${targetName}` : ""}`}
                </button>
                <button
                  type="button"
                  onClick={() => { setPlan(null); setDraft([]); }}
                  className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
                >
                  Discard
                </button>
                {creatingProject && !newProjectTitle.trim() ? <p className="text-xs text-rose-700">Name the new project first.</p> : null}
                {problems.length ? <p className="text-xs text-rose-700">Fix the time block marked above first.</p> : null}
              </div>
            </div>
          </div>
        ) : null}
      </section>

      <WorkspaceCalendarFoundation key={calendarKey} />
    </div>
  );
}

const smallInput = "rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-xs text-slate-800 outline-none focus:border-slate-400";
