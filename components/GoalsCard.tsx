"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { browserTimeZone, SCHEDULES_CHANGED_EVENT, type InstructionView } from "@/components/BriefingCard";
import { TASKS_CHANGED_EVENT } from "@/components/TaskListCard";

export const GOALS_CHANGED_EVENT = "mate-e:goals-changed";

type ProgressStatus = "no_tasks" | "done" | "ahead" | "on_track" | "behind" | "past_target" | "no_date";

type Goal = {
  id: string;
  title: string;
  why: string | null;
  targetDate: string | null;
  metric: string | null;
  status: string;
  createdAt: string;
  projects: Array<{ id: string; title: string }>;
  progress: {
    total: number;
    done: number;
    share: number | null;
    completedThisWeek: number;
    perWeek: number;
    daysDelta: number | null;
    status: ProgressStatus;
    projectedFinish: string | null;
    milestones: Array<{ projectId: string; title: string; done: number; total: number }>;
    habits: Array<{ taskId: string; title: string; streak: number }>;
  };
};

type Payload = { goals: Goal[]; projects: Array<{ id: string; title: string; goalId: string | null }>; review: InstructionView | null };
type Draft = { title: string; why: string; targetDate: string; metric: string; projectIds: string[] };

const EMPTY_DRAFT: Draft = { title: "", why: "", targetDate: "", metric: "", projectIds: [] };

function days(count: number) {
  return `${count} day${count === 1 ? "" : "s"}`;
}

/** The goal's standing in a few words, with its colour. */
function standing(goal: Goal): { label: string; tone: string } {
  const { status, daysDelta } = goal.progress;
  if (goal.status === "ACHIEVED") return { label: "Achieved", tone: "bg-emerald-50 text-emerald-800" };
  if (goal.status === "DROPPED") return { label: "Dropped", tone: "bg-slate-100 text-slate-600" };
  switch (status) {
    case "ahead": return { label: `${days(daysDelta ?? 0)} ahead`, tone: "bg-emerald-50 text-emerald-800" };
    case "behind": return { label: `${days(-(daysDelta ?? 0))} behind`, tone: "bg-amber-50 text-amber-900" };
    case "past_target": return { label: "Past target date", tone: "bg-rose-50 text-rose-800" };
    case "done": return { label: "All tasks done", tone: "bg-emerald-50 text-emerald-800" };
    case "no_tasks": return { label: "No tasks yet", tone: "bg-slate-100 text-slate-600" };
    case "no_date": return { label: "No target date", tone: "bg-slate-100 text-slate-600" };
    default: return { label: "On track", tone: "bg-teal-50 text-teal-900" };
  }
}

function shortDate(iso: string, utc = false) {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", ...(utc ? { timeZone: "UTC" } : {}) });
}

/**
 * Goals and progress (build guide, Feature 6): goals above projects, with progress
 * computed from the linked projects' tasks, habit streaks, and the Friday weekly review.
 */
export default function GoalsCard({ currentProjectId }: { currentProjectId: string | null }) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [editing, setEditing] = useState<string | null>(null); // goal id, or "new"
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/goals", { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean } & Payload;
      if (data.ok) setPayload({ goals: data.goals, projects: data.projects, review: data.review });
    } catch {
      setPayload((current) => current ?? { goals: [], projects: [], review: null });
    }
  }, []);

  useEffect(() => {
    void load();
    const events = [GOALS_CHANGED_EVENT, TASKS_CHANGED_EVENT, SCHEDULES_CHANGED_EVENT];
    events.forEach((name) => window.addEventListener(name, load));
    return () => events.forEach((name) => window.removeEventListener(name, load));
  }, [load]);

  function startNew() {
    setDraft({ ...EMPTY_DRAFT, projectIds: currentProjectId ? [currentProjectId] : [] });
    setEditing("new");
  }

  function startEdit(goal: Goal) {
    setDraft({
      title: goal.title,
      why: goal.why ?? "",
      targetDate: goal.targetDate ? goal.targetDate.slice(0, 10) : "",
      metric: goal.metric ?? "",
      projectIds: goal.projects.map((project) => project.id),
    });
    setEditing(goal.id);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setBusy("save");
    try {
      const isNew = editing === "new";
      const response = await fetch(isNew ? "/api/goals" : `/api/goals/${editing}`, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, targetDate: draft.targetDate || null, timeZone: browserTimeZone() }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't save the goal.");
      setEditing(null);
      toast.success(isNew ? "Goal set. Your weekly review will report on it each Friday." : "Goal saved.");
      await load();
      window.dispatchEvent(new Event(SCHEDULES_CHANGED_EVENT));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save the goal.");
    } finally {
      setBusy(null);
    }
  }

  async function setStatus(goal: Goal, status: "ACTIVE" | "ACHIEVED" | "DROPPED") {
    setBusy(goal.id);
    try {
      const response = await fetch(`/api/goals/${goal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't update the goal.");
      if (status === "ACHIEVED") toast.success(`Achieved: ${goal.title}`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update the goal.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(goal: Goal) {
    if (!window.confirm(`Remove the goal "${goal.title}"? Its projects and tasks stay.`)) return;
    setBusy(goal.id);
    const response = await fetch(`/api/goals/${goal.id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) toast.error("Couldn't remove the goal.");
    setEditing(null);
    setBusy(null);
    await load();
  }

  async function reviewNow() {
    if (!payload?.review) return;
    setBusy("review");
    try {
      const response = await fetch(`/api/instructions/${payload.review.id}/run`, { method: "POST" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; skipped?: boolean; message?: string; error?: string } | null;
      if (data?.skipped) toast(data.message || "There's nothing to review yet.");
      else if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't run the review.");
      else {
        toast.success("Your weekly review is at the top of this page.");
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      window.dispatchEvent(new Event(SCHEDULES_CHANGED_EVENT));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't run the review.");
    } finally {
      setBusy(null);
    }
  }

  if (!payload) return null;
  const active = payload.goals.filter((goal) => goal.status === "ACTIVE");
  const closed = payload.goals.filter((goal) => goal.status !== "ACTIVE");
  const shown = showClosed ? [...active, ...closed] : active;

  return (
    <section aria-labelledby="goals-heading" className="rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="goals-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Goals</h2>
          <p className="mt-1 text-sm text-slate-600">
            What you&apos;re working toward. Progress is measured from the tasks in each goal&apos;s projects.
          </p>
        </div>
        {editing !== "new" ? (
          <button type="button" onClick={startNew} className="rounded-full bg-slate-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800">
            New goal
          </button>
        ) : null}
      </div>

      {editing === "new" ? (
        <GoalForm draft={draft} setDraft={setDraft} projects={payload.projects} busy={busy === "save"} onSubmit={save} onCancel={() => setEditing(null)} submitLabel="Set goal" />
      ) : null}

      {!active.length && editing !== "new" ? (
        <p className="mt-4 rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
          No goals yet. Set one, like &ldquo;Launch the website by March 1&rdquo;, and link the projects that get you there. Mate-E tracks your pace and sends a weekly review every Friday.
        </p>
      ) : null}

      <ul className="mt-4 space-y-3">
        {shown.map((goal) => {
          const { label, tone } = standing(goal);
          const percent = goal.progress.share === null ? null : Math.round(goal.progress.share * 100);
          const closedGoal = goal.status !== "ACTIVE";
          if (editing === goal.id) {
            return (
              <li key={goal.id} className="rounded-2xl border border-slate-200 p-4">
                <GoalForm draft={draft} setDraft={setDraft} projects={payload.projects} busy={busy === "save"} onSubmit={save} onCancel={() => setEditing(null)} submitLabel="Save" onDelete={() => void remove(goal)} />
              </li>
            );
          }
          return (
            <li key={goal.id} className={`rounded-2xl border border-slate-200 p-4 ${closedGoal ? "opacity-70" : ""}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-950">{goal.title}</p>
                  {goal.why ? <p className="mt-0.5 text-xs text-slate-500">Why: {goal.why}</p> : null}
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${tone}`}>{label}</span>
              </div>

              {percent !== null ? (
                <div className="mt-3">
                  <div className="h-2 rounded-full bg-slate-100" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={`${goal.title} progress`}>
                    <div className="h-2 rounded-full bg-teal-600" style={{ width: `${percent}%` }} />
                  </div>
                </div>
              ) : null}

              <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
                {goal.progress.total ? <span>{goal.progress.done} of {goal.progress.total} tasks done ({percent}%)</span> : null}
                {goal.progress.total ? <span>{goal.progress.completedThisWeek} this week · {goal.progress.perWeek}/week</span> : null}
                {goal.targetDate ? <span>Target {shortDate(goal.targetDate, true)}</span> : null}
                {goal.progress.projectedFinish && !closedGoal ? <span>At this pace: {shortDate(goal.progress.projectedFinish)}</span> : null}
                {goal.metric ? <span>Measure: {goal.metric}</span> : null}
              </p>

              {goal.progress.milestones.length ? (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {goal.progress.milestones.map((milestone) => (
                    <li key={milestone.projectId} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-700">
                      {milestone.title} · {milestone.done}/{milestone.total}
                    </li>
                  ))}
                </ul>
              ) : !closedGoal ? (
                <p className="mt-2 text-xs text-slate-500">No projects linked yet. Edit the goal to link one, or plan its first milestone.</p>
              ) : null}

              {goal.progress.habits.length ? (
                <p className="mt-2 text-xs text-slate-600">
                  Habits: {goal.progress.habits.map((habit) => `${habit.title} (${habit.streak ? `${habit.streak} in a row` : "streak broken"})`).join(" · ")}
                </p>
              ) : null}

              <div className="mt-3 flex flex-wrap gap-1.5">
                {closedGoal ? (
                  <ActionButton label="Reopen" busy={busy === goal.id} onClick={() => void setStatus(goal, "ACTIVE")} />
                ) : (
                  <>
                    <Link
                      href={`/plan?objective=${encodeURIComponent(goal.title)}${goal.targetDate ? `&deadline=${goal.targetDate.slice(0, 10)}` : ""}&goal=${goal.id}`}
                      title="Plan steps toward this goal in your current project; that project then counts toward it."
                      className="rounded-full border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-900 hover:bg-teal-100"
                    >
                      Plan next steps
                    </Link>
                    <ActionButton label="Edit" busy={false} onClick={() => startEdit(goal)} />
                    <ActionButton label="Mark achieved" busy={busy === goal.id} onClick={() => void setStatus(goal, "ACHIEVED")} />
                    <ActionButton label="Drop" busy={busy === goal.id} onClick={() => void setStatus(goal, "DROPPED")} />
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {closed.length ? (
        <button type="button" onClick={() => setShowClosed((value) => !value)} className="mt-3 text-xs font-medium text-slate-600 hover:underline">
          {showClosed ? "Hide achieved and dropped" : `Show achieved and dropped (${closed.length})`}
        </button>
      ) : null}

      {payload.review ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-4 py-3">
          <p className="text-xs text-slate-700">
            <span className="font-medium text-slate-950">Weekly review</span> ·{" "}
            {payload.review.enabled ? `${payload.review.description}${payload.review.emailEnabled ? ", by email and here" : ", here"}` : "turned off"}
          </p>
          {active.length ? (
            <button
              type="button"
              onClick={() => void reviewNow()}
              disabled={busy === "review"}
              className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-60"
            >
              {busy === "review" ? "Reviewing…" : "Review my week now"}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ActionButton({ label, busy, onClick }: { label: string; busy: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
    >
      {label}
    </button>
  );
}

function GoalForm({
  draft, setDraft, projects, busy, onSubmit, onCancel, submitLabel, onDelete,
}: {
  draft: Draft;
  setDraft: React.Dispatch<React.SetStateAction<Draft>>;
  projects: Payload["projects"];
  busy: boolean;
  onSubmit: (event: React.FormEvent) => void;
  onCancel: () => void;
  submitLabel: string;
  onDelete?: () => void;
}) {
  const field = "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus:border-teal-500 focus:outline-none";
  const toggle = (id: string) => setDraft((current) => ({
    ...current,
    projectIds: current.projectIds.includes(id) ? current.projectIds.filter((value) => value !== id) : [...current.projectIds, id],
  }));
  return (
    <form onSubmit={onSubmit} className="mt-4 space-y-3">
      <label className="block text-xs font-medium text-slate-700">
        Goal
        <input value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} required maxLength={160} placeholder="Launch the website" className={field} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-medium text-slate-700">
          Target date
          <input type="date" value={draft.targetDate} onChange={(event) => setDraft((current) => ({ ...current, targetDate: event.target.value }))} className={field} />
        </label>
        <label className="block text-xs font-medium text-slate-700">
          How you&apos;ll measure it <span className="font-normal text-slate-500">(optional)</span>
          <input value={draft.metric} onChange={(event) => setDraft((current) => ({ ...current, metric: event.target.value }))} maxLength={200} placeholder="10 paying customers" className={field} />
        </label>
      </div>
      <label className="block text-xs font-medium text-slate-700">
        Why it matters <span className="font-normal text-slate-500">(optional)</span>
        <input value={draft.why} onChange={(event) => setDraft((current) => ({ ...current, why: event.target.value }))} maxLength={600} className={field} />
      </label>
      {projects.length ? (
        <fieldset>
          <legend className="text-xs font-medium text-slate-700">Projects that count toward it</legend>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {projects.map((project) => {
              const checked = draft.projectIds.includes(project.id);
              return (
                <label key={project.id} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs focus-within:ring-2 focus-within:ring-teal-400 ${checked ? "border-teal-400 bg-teal-50 text-teal-900" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
                  <input type="checkbox" className="sr-only" checked={checked} onChange={() => toggle(project.id)} />
                  {checked ? "✓ " : ""}{project.title}
                </label>
              );
            })}
          </div>
          <p className="mt-1 text-xs text-slate-500">A project counts toward one goal at a time.</p>
        </fieldset>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy || !draft.title.trim()} className="rounded-full bg-slate-950 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60">
          {busy ? "Saving…" : submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="rounded-full border border-slate-300 px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50">Cancel</button>
        {onDelete ? (
          <button type="button" onClick={onDelete} className="ml-auto text-xs font-medium text-rose-700 hover:underline">Remove goal</button>
        ) : null}
      </div>
    </form>
  );
}
