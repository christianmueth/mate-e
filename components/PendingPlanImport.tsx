"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import { addStepsAsGoals, clearPendingPlan, PENDING_PLAN_KEY, readPendingPlan, type GeneratedPlan } from "@/components/generatedPlan";

/**
 * Offers to add a plan made with the homepage's free generator (saved there when it is made)
 * to the active project: each to-do becomes its own goal in the Goals list.
 * Nothing is added until the user says so.
 */
export default function PendingPlanImport() {
  const [plan, setPlan] = useState<GeneratedPlan | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const refresh = () => setPlan(readPendingPlan());
    // Keeps an open Do page in step when the plan is made or added in another tab.
    const onStorage = (event: StorageEvent) => {
      if (event.key === PENDING_PLAN_KEY) refresh();
    };
    refresh();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  if (!plan) return null;

  async function addPlan() {
    if (!plan || saving) return;
    setSaving(true);
    try {
      const { added, failed, firstError } = await addStepsAsGoals(plan);
      if (added) window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      if (!added) {
        toast.error(firstError || "Couldn't add the goals. Please try again.");
        return;
      }
      clearPendingPlan();
      setPlan(null);
      if (failed) toast.warning(`Added ${added} goal${added === 1 ? "" : "s"}; ${failed} couldn't be saved.`);
      else toast.success(`Added ${added} goals to your list.`);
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
          {saving ? "Adding…" : `Add all ${plan.steps.length} to my goals`}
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
