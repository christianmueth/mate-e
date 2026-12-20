"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import { clearPendingPlan, readPendingPlan, type GeneratedPlan } from "@/components/generatedPlan";

/**
 * Offers to add a plan made with the homepage's free generator (and saved there with
 * "Save to my Mate-E workspace") to the active project: the plan becomes a goal and
 * each step a task under it. Nothing is added until the user says so.
 */
export default function PendingPlanImport() {
  const [plan, setPlan] = useState<GeneratedPlan | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPlan(readPendingPlan());
  }, []);

  if (!plan) return null;

  async function addPlan() {
    if (!plan || saving) return;
    setSaving(true);
    try {
      const goalResponse = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: plan.title, description: "Planned with Mate-E's task list generator." }),
      });
      const goalData = (await goalResponse.json().catch(() => null)) as { ok?: boolean; task?: { id?: string }; error?: string } | null;
      const goalId = goalData?.task?.id;
      if (!goalResponse.ok || !goalId) throw new Error(goalData?.error || "Couldn't add the plan.");

      // In order, so the steps keep the plan's order.
      let failed = 0;
      for (const step of plan.steps) {
        const response = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: step.task, description: step.detail || null, parentId: goalId }),
        });
        if (!response.ok) failed += 1;
      }

      clearPendingPlan();
      setPlan(null);
      window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      if (failed) toast.warning(`Added "${plan.title}", but ${failed} step${failed === 1 ? "" : "s"} couldn't be saved.`);
      else toast.success(`Added "${plan.title}" with ${plan.steps.length} steps to your goals.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't add the plan.");
    } finally {
      setSaving(false);
    }
  }

  function dismiss() {
    clearPendingPlan();
    setPlan(null);
  }

  return (
    <section aria-labelledby="pending-plan" className="rounded-3xl border border-teal-200 bg-teal-50/60 p-5 shadow-sm sm:p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Your saved plan</p>
      <h2 id="pending-plan" className="mt-1 text-lg font-semibold text-teal-950">{plan.title}</h2>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-slate-700">
        {plan.steps.map((step, index) => (
          <li key={`${index}-${step.task}`}>{step.task}</li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={addPlan}
          disabled={saving}
          className="rounded-full bg-teal-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-60"
        >
          {saving ? "Adding…" : "Add to my goals"}
        </button>
        <button
          type="button"
          onClick={dismiss}
          disabled={saving}
          className="rounded-full border border-teal-200 bg-white px-5 py-2.5 text-sm font-medium text-teal-900 hover:bg-teal-50"
        >
          Dismiss
        </button>
      </div>
    </section>
  );
}
