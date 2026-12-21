"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import { addStepsAsGoals, clearPendingPlan, keepPendingSteps, PENDING_PLAN_KEY, readPendingPlan, type GeneratedPlan } from "@/components/generatedPlan";

/**
 * Offers to add a plan made with the homepage's free generator (saved there when it is made)
 * to the active project: all of it, or just the to-dos the user picks. Each becomes its own goal.
 * Nothing is added until the user says so.
 */
export default function PendingPlanImport() {
  const [plan, setPlan] = useState<GeneratedPlan | null>(null);
  /** The to-do being added, or "all". */
  const [saving, setSaving] = useState<number | "all" | null>(null);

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

  async function add(target: number | "all") {
    if (!plan || saving !== null) return;
    const chosen = target === "all" ? plan.steps : [plan.steps[target]];
    setSaving(target);
    try {
      const done = new Set<GeneratedPlan["steps"][number]>();
      const { added, failed, firstError } = await addStepsAsGoals({ title: plan.title, steps: chosen }, (index) => done.add(chosen[index]));
      if (!added) {
        toast.error(firstError || "Couldn't add that. Please try again.");
        return;
      }
      window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      const left = plan.steps.filter((step) => !done.has(step));
      keepPendingSteps(plan, left);
      setPlan(left.length ? { title: plan.title, steps: left } : null);
      if (failed) toast.warning(`Added ${added} goal${added === 1 ? "" : "s"}; ${failed} couldn't be saved.`);
      else toast.success(added === 1 ? "Added to your goals." : `Added ${added} goals to your list.`);
    } finally {
      setSaving(null);
    }
  }

  function dismiss() {
    clearPendingPlan();
    setPlan(null);
  }

  return (
    <section aria-labelledby="pending-plan" className="ai-glow rounded-3xl border border-teal-200 bg-teal-50/60 p-5 shadow-sm sm:p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Your saved plan</p>
      <h2 id="pending-plan" className="mt-1 text-lg font-semibold text-teal-950">{plan.title}</h2>
      <ul className="mt-3 divide-y divide-teal-100 text-sm text-slate-800">
        {plan.steps.map((step, index) => (
          <li key={`${index}-${step.task}`} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">{step.task}</span>
            <button
              type="button"
              onClick={() => void add(index)}
              disabled={saving !== null}
              aria-label={`Add "${step.task}" to my goals`}
              className="shrink-0 rounded-full border border-teal-300 bg-white px-3 py-1.5 text-xs font-medium text-teal-900 hover:bg-teal-100 disabled:opacity-60"
            >
              {saving === index ? "Adding…" : "+ Add"}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void add("all")}
          disabled={saving !== null}
          className="rounded-full bg-teal-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-60"
        >
          {saving === "all" ? "Adding…" : plan.steps.length === 1 ? "Add to my goals" : `Add all ${plan.steps.length} to my goals`}
        </button>
        <button
          type="button"
          onClick={dismiss}
          disabled={saving !== null}
          className="rounded-full border border-teal-200 bg-white px-5 py-2.5 text-sm font-medium text-teal-900 hover:bg-teal-50"
        >
          Dismiss
        </button>
      </div>
    </section>
  );
}
