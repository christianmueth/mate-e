"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import CardCarousel from "@/components/CardCarousel";
import Skeleton from "@/components/Skeleton";
import SectionIcon from "@/components/SectionIcon";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";

type Proposal = { title: string; notes: string; due: string | null; taskId?: string | null };
type Job = {
  id: string;
  instruction: string;
  status: "QUEUED" | "RUNNING" | "READY" | "FAILED" | "CANCELLED";
  goalId: string | null;
  steps: Array<{ tool: string; label: string; at: string }>;
  toolCalls: number;
  budget: number;
  summary: string | null;
  document: { id: string; href: string; kind?: "document" | "presentation" } | null;
  proposals: Proposal[];
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
};

/** What the carousel calls each job, by its state. */
const JOB_LABEL: Record<Job["status"], string> = { QUEUED: "Starting", RUNNING: "Working on it", READY: "Ready", FAILED: "Stopped", CANCELLED: "Cancelled" };

/** Background agents: long research jobs that run while you do other things and end in a document or presentation plus suggested goals. */
export default function AgentJobsCard() {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [goals, setGoals] = useState<Array<{ id: string; title: string }>>([]);
  const [instruction, setInstruction] = useState("");
  const [goalId, setGoalId] = useState("");
  const [output, setOutput] = useState<"document" | "presentation">("document");
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/agents", { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean; jobs?: Job[] };
      if (data.ok) setJobs(data.jobs ?? []);
    } catch {
      setJobs((current) => current ?? []);
    }
  }, []);

  const loadGoals = useCallback(async () => {
    try {
      const response = await fetch("/api/goals", { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean; goals?: Array<{ id: string; title: string; status: string }> };
      if (data.ok) setGoals((data.goals ?? []).filter((goal) => goal.status !== "DONE").map((goal) => ({ id: goal.id, title: goal.title })));
    } catch {
      // the goal picker is optional
    }
  }, []);

  useEffect(() => {
    void load();
    void loadGoals();
    const onChange = () => void loadGoals();
    window.addEventListener(TASKS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(TASKS_CHANGED_EVENT, onChange);
  }, [load, loadGoals]);

  // Watch running jobs.
  const running = (jobs ?? []).some((job) => job.status === "QUEUED" || job.status === "RUNNING");
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void load(), 8_000);
    return () => window.clearInterval(timer);
  }, [running, load]);

  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (instruction.trim().length < 8) return;
    setStarting(true);
    try {
      const response = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction, goalId: goalId || undefined, presentation: output === "presentation", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; jobs?: Job[] } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't start the job.");
      setJobs(data.jobs ?? null);
      setInstruction("");
      setGoalId("");
      setOutput("document");
      toast.success("Started. Mate-E will email you when it's ready.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't start the job.");
    } finally {
      setStarting(false);
    }
  }

  async function act(job: Job, action: "cancel" | "retry" | "add_goals" | "close" | "reopen", indexes?: number[]) {
    setBusy(`${job.id}:${action}:${indexes?.join(",") ?? ""}`);
    try {
      const response = await fetch(`/api/agents/${job.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, indexes }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; message?: string; added?: string[] } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "That didn't work.");
      if (action === "close") {
        // Gone from the list right away; Undo brings it back.
        setJobs((current) => (current ?? []).filter((item) => item.id !== job.id));
        toast.success("Job closed.", { action: { label: "Undo", onClick: () => void act(job, "reopen") } });
      } else if (action === "add_goals") {
        const count = data.added?.length ?? 0;
        toast.success(count === 1 ? `Added goal: ${data.added![0]}` : `Added ${count} goals.`);
        window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      } else if (data.message) {
        toast.success(data.message);
      }
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That didn't work.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="agents-heading" className="ai-card rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <h2 id="agents-heading" className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500"><SectionIcon name="jobs" />Background jobs</h2>
      <p className="mt-1 text-sm text-slate-600">Hand off research. Mate-E writes it up or builds a presentation while you work.</p>

      <form onSubmit={(event) => void start(event)} className="mt-3 grid gap-2">
        <textarea
          value={instruction}
          onChange={(event) => setInstruction(event.target.value)}
          rows={2}
          maxLength={1000}
          placeholder={output === "presentation" ? "e.g. Research the landscaping market in Austin and pitch my business to a first investor" : "e.g. Research what it takes to start a landscaping business in Austin and create a 3-month plan"}
          aria-label="What should Mate-E work on?"
          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
        />
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="What to make" className="flex gap-1 rounded-full bg-slate-100 p-1">
            {(["document", "presentation"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={output === value}
                onClick={() => setOutput(value)}
                className={`rounded-full px-3 py-1 text-xs font-medium ${output === value ? "bg-white text-teal-900 shadow-sm ring-1 ring-teal-200" : "bg-transparent text-slate-600 hover:text-slate-950"}`}
              >
                {value === "document" ? "Document" : "Presentation"}
              </button>
            ))}
          </div>
          {goals.length ? (
            <select value={goalId} onChange={(event) => setGoalId(event.target.value)} aria-label="For goal" className="min-w-0 max-w-[16rem] rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm">
              <option value="">For the whole project</option>
              {goals.map((goal) => <option key={goal.id} value={goal.id}>For: {goal.title}</option>)}
            </select>
          ) : null}
          <button type="submit" disabled={starting || instruction.trim().length < 8} className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white disabled:bg-slate-300">
            {starting ? "Starting…" : "Start job"}
          </button>
        </div>
      </form>

      {jobs === null ? (
        <Skeleton label="Loading…" rows={2} />
      ) : jobs.length ? (
        // One job at a time: arrows, dots or swipe to see the others.
        <div className="mt-4">
          <CardCarousel label="Background jobs" pages={jobs.map((job) => ({ id: job.id, label: JOB_LABEL[job.status] ?? "Job", content: (
            <div className="rounded-2xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 flex-1 text-sm font-medium text-slate-950">{job.instruction}</p>
                <StatusBadge job={job} />
                {job.status === "READY" || job.status === "FAILED" ? (
                  <button type="button" disabled={busy !== null} onClick={() => void act(job, "close")} aria-label={`Close job: ${job.instruction}`} className="shrink-0 text-xs font-medium text-slate-500 hover:text-slate-900 hover:underline disabled:opacity-50">
                    Close
                  </button>
                ) : null}
              </div>

              {job.status === "QUEUED" || job.status === "RUNNING" ? (
                <div className="mt-2">
                  <div className="h-1.5 rounded-full bg-slate-100" role="progressbar" aria-label="Job progress" aria-valuenow={job.toolCalls} aria-valuemin={0} aria-valuemax={job.budget}>
                    <div className="h-1.5 rounded-full bg-indigo-500 transition-all" style={{ width: `${Math.max(4, Math.min(100, (job.toolCalls / job.budget) * 100))}%` }} />
                  </div>
                  <p className="mt-1.5 truncate text-xs text-slate-500">{job.steps.length ? job.steps[job.steps.length - 1].label : "Getting started…"}</p>
                  <button type="button" disabled={busy !== null} onClick={() => void act(job, "cancel")} className="mt-1 text-xs font-medium text-slate-600 hover:underline">Stop</button>
                </div>
              ) : null}

              {job.status === "READY" ? (
                <div className="mt-2 grid gap-2">
                  {job.summary ? <p className="text-sm text-slate-700">{job.summary}</p> : null}
                  {job.document ? (
                    <Link href={job.document.href} className="w-fit rounded-full bg-indigo-800 px-3 py-1 text-xs font-medium text-white">Open the {job.document.kind === "presentation" ? "presentation" : "document"}</Link>
                  ) : null}
                  {job.proposals.length ? (
                    <div>
                      <p className="text-xs font-semibold text-slate-700">Suggested goals</p>
                      <ul className="mt-1 space-y-1">
                        {job.proposals.map((proposal, index) => (
                          <li key={`${job.id}-${index}`} className="flex items-start justify-between gap-2 text-sm">
                            <span className="min-w-0">
                              <span className="text-slate-900">{proposal.title}</span>
                              {proposal.due ? <span className="text-xs text-slate-500"> · by {new Date(`${proposal.due}T12:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span> : null}
                              {proposal.notes ? <span className="block text-xs text-slate-500">{proposal.notes}</span> : null}
                            </span>
                            {proposal.taskId ? (
                              <span className="shrink-0 text-xs font-medium text-emerald-700">Added</span>
                            ) : (
                              <button type="button" disabled={busy !== null} onClick={() => void act(job, "add_goals", [index])} aria-label={`Add goal ${proposal.title}`} className="shrink-0 rounded-full border border-slate-300 px-2.5 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                                Add
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                      {job.proposals.filter((proposal) => !proposal.taskId).length > 1 ? (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void act(job, "add_goals", job.proposals.map((proposal, index) => (proposal.taskId ? -1 : index)).filter((index) => index >= 0))}
                          className="mt-1 text-xs font-medium text-indigo-800 hover:underline"
                        >
                          Add all
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {job.status === "FAILED" ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-rose-700">{job.error || "It stopped before finishing."}</span>
                  <button type="button" disabled={busy !== null} onClick={() => void act(job, "retry")} className="rounded-full border border-slate-300 px-2.5 py-0.5 text-xs font-medium text-slate-700">Try again</button>
                </div>
              ) : null}
            </div>
          ) }))} />
        </div>
      ) : null}
    </section>
  );
}

function StatusBadge({ job }: { job: Job }) {
  const styles: Record<Job["status"], [string, string]> = {
    QUEUED: ["Starting", "bg-slate-100 text-slate-700"],
    RUNNING: [`Working · ${job.toolCalls} of ~${job.budget} steps`, "bg-indigo-50 text-indigo-800"],
    READY: ["Ready", "bg-emerald-50 text-emerald-800"],
    FAILED: ["Stopped", "bg-rose-50 text-rose-700"],
    CANCELLED: ["Cancelled", "bg-slate-100 text-slate-600"],
  };
  const [label, style] = styles[job.status] ?? styles.QUEUED;
  return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${style}`}>{label}</span>;
}
