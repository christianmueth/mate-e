"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { addStepsAsGoals, clearPendingPlan, downloadPlanPdf, isSignedInBrowser, planAsText, savePendingPlan, type GeneratedPlan } from "@/components/generatedPlan";

const EXAMPLES: Array<{ label: string; goal: string }> = [
  { label: "Plan my day", goal: "Plan my workday around two client deliverables and my inbox" },
  { label: "Launch a business", goal: "Launch my own consulting business" },
  { label: "Find new clients", goal: "Find three new clients this quarter" },
];

/**
 * The homepage's no-signup AI task list generator (POST /api/public/task-plan).
 * `example` is server-rendered sample output, shown until the visitor's own plan replaces it.
 * `workspaceHref` is where "Save to my workspace" goes; the Do page picks the plan up from there.
 */
export default function FreeTaskListGenerator({ workspaceHref, example }: { workspaceHref: string; example?: ReactNode }) {
  const [goal, setGoal] = useState("");
  const [plan, setPlan] = useState<GeneratedPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [adding, setAdding] = useState(false);
  /** Goals added from the current plan; set once "Add to my goals" succeeds. */
  const [addedCount, setAddedCount] = useState<number | null>(null);

  async function generate(event: FormEvent) {
    event.preventDefault();
    const trimmed = goal.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setError(null);
    setCopied(false);
    setAddedCount(null);
    try {
      const response = await fetch("/api/public/task-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal: trimmed }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof data?.error === "string" ? data.error : "Something went wrong. Please try again.");
        return;
      }
      setPlan(data as GeneratedPlan);
      // Waits on the Do page, to add or dismiss there, until it is added to goals.
      savePendingPlan(data as GeneratedPlan);
    } catch {
      setError("Couldn't reach Mate-E. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function copyPlan() {
    if (!plan) return;
    try {
      await navigator.clipboard.writeText(planAsText(plan));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function downloadPdf() {
    if (!plan || downloading) return;
    setDownloading(true);
    try {
      await downloadPlanPdf(plan);
    } catch {
      setError("Couldn't create the PDF. Try Copy plan instead.");
    } finally {
      setDownloading(false);
    }
  }

  async function addToGoals() {
    if (!plan || adding) return;
    if (!isSignedInBrowser()) {
      // Visitors sign up first; the Do page then offers to add the saved plan.
      savePendingPlan(plan);
      window.location.href = workspaceHref;
      return;
    }
    setAdding(true);
    setError(null);
    try {
      const { added, failed, firstError } = await addStepsAsGoals(plan);
      if (!added) {
        setError(firstError || "Couldn't add the goals. Please try again.");
        return;
      }
      setAddedCount(added);
      clearPendingPlan();
      if (failed) setError(`${failed} to-do${failed === 1 ? "" : "s"} couldn't be added.`);
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="w-full text-left">
      <form onSubmit={generate} className="flex flex-col gap-3">
        <label htmlFor="free-goal" className="text-sm font-medium text-slate-700">
          What do you want to accomplish?
        </label>
        <input
          id="free-goal"
          type="text"
          value={goal}
          maxLength={200}
          onChange={(event) => setGoal(event.target.value)}
          placeholder="e.g. Win three new clients"
          className="w-full rounded-[1.6rem] border border-teal-200 bg-white px-5 py-4 text-lg text-teal-950 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
        />
        <div className="flex flex-wrap items-center gap-2">
          {EXAMPLES.map((option) => (
            <button
              key={option.label}
              type="button"
              onClick={() => setGoal(option.goal)}
              className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600 hover:border-teal-200 hover:bg-teal-50"
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={loading || goal.trim().length < 3}
            className="rounded-full bg-teal-600 px-6 py-3 text-sm font-medium text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {loading ? "Building your plan…" : "Generate My Plan"}
          </button>
          <p className="text-xs text-slate-500">Try it free. No signup required.</p>
        </div>
      </form>

      <div aria-live="polite">
        {error ? <p className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{error}</p> : null}

        {plan ? (
          <div className="mt-6 rounded-[1.6rem] border border-teal-100 bg-teal-50/40 p-5 sm:p-6">
            <h3 className="text-lg font-semibold text-teal-950">{plan.title}</h3>
            <ol className="mt-4 space-y-3">
              {plan.steps.map((step, index) => (
                <li key={`${index}-${step.task}`} className="flex gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-600 text-xs font-semibold text-white">
                    {index + 1}
                  </span>
                  <div>
                    <p className="font-medium text-slate-900">{step.task}</p>
                    <p className="text-sm leading-6 text-slate-600">{step.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {addedCount ? (
                <a
                  href="/do"
                  className="rounded-full bg-teal-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-700"
                >
                  ✓ {addedCount} goals added · Open my goals →
                </a>
              ) : (
                <button
                  type="button"
                  onClick={addToGoals}
                  disabled={adding}
                  className="rounded-full bg-teal-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {adding ? "Adding goals…" : `Add all ${plan.steps.length} to my goals`}
                </button>
              )}
              <button
                type="button"
                onClick={downloadPdf}
                disabled={downloading}
                className="rounded-full border border-teal-200 bg-white px-5 py-2.5 text-sm font-medium text-teal-900 hover:bg-teal-50 disabled:opacity-60"
              >
                {downloading ? "Preparing PDF…" : "Download PDF"}
              </button>
              <button
                type="button"
                onClick={copyPlan}
                className="rounded-full border border-teal-200 bg-white px-5 py-2.5 text-sm font-medium text-teal-900 hover:bg-teal-50"
              >
                {copied ? "Copied" : "Copy plan"}
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-500">Each to-do becomes its own goal in your Mate-E goals list. Not ready yet? The plan will be waiting on your Do page. New to Mate-E? You&apos;ll create a free account first.</p>
          </div>
        ) : (
          example
        )}
      </div>
    </div>
  );
}
