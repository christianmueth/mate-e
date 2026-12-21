/**
 * A plan from the homepage's free task list generator, and the hand-off that carries it
 * to the Do page: the homepage stores each new plan in localStorage, and the Do page offers
 * to add it to the active project or dismiss it (PendingPlanImport).
 */

export type GeneratedPlan = { title: string; steps: Array<{ task: string; detail: string }> };

export const PENDING_PLAN_KEY = "mate-e:pending-plan";
/** A plan left behind longer than this is dropped instead of offered. */
const PENDING_PLAN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function savePendingPlan(plan: GeneratedPlan) {
  try {
    window.localStorage.setItem(PENDING_PLAN_KEY, JSON.stringify({ plan, savedAt: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

/** Keeps the to-dos that weren't added waiting on the Do page, or clears the plan if none are left. */
export function keepPendingSteps(plan: GeneratedPlan, steps: GeneratedPlan["steps"]) {
  if (steps.length) savePendingPlan({ title: plan.title, steps });
  else clearPendingPlan();
}

export function readPendingPlan(): GeneratedPlan | null {
  try {
    const raw = window.localStorage.getItem(PENDING_PLAN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { plan?: GeneratedPlan; savedAt?: number };
    const plan = parsed.plan;
    const fresh = typeof parsed.savedAt === "number" && Date.now() - parsed.savedAt < PENDING_PLAN_MAX_AGE_MS;
    if (!fresh || !plan || typeof plan.title !== "string" || !Array.isArray(plan.steps)) {
      clearPendingPlan();
      return null;
    }
    const steps = plan.steps
      .filter((step) => step && typeof step.task === "string" && step.task.trim())
      .map((step) => ({ task: step.task.trim().slice(0, 160), detail: typeof step.detail === "string" ? step.detail.trim().slice(0, 2000) : "" }))
      .slice(0, 12);
    return steps.length ? { title: plan.title.trim().slice(0, 160) || "My plan", steps } : null;
  } catch {
    return null;
  }
}

export function clearPendingPlan() {
  try {
    window.localStorage.removeItem(PENDING_PLAN_KEY);
  } catch {
    // Storage unavailable (private mode); nothing to clear.
  }
}

/** True when Clerk's browser SDK has a signed-in user on this page. */
export function isSignedInBrowser() {
  return Boolean((window as unknown as { Clerk?: { user?: unknown } }).Clerk?.user);
}

/**
 * Adds every to-do of the plan as its own goal in the active project (the Do page's Goals
 * list), in the plan's order. Needs a signed-in user. Returns how many were added and failed;
 * `onAdded` gets the index of each step as it is saved.
 */
export async function addStepsAsGoals(plan: GeneratedPlan, onAdded?: (index: number) => void) {
  let added = 0;
  let failed = 0;
  let firstError: string | null = null;
  for (const [index, step] of plan.steps.entries()) {
    try {
      const response = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: step.task, description: step.detail || null }),
      });
      if (response.ok) {
        added += 1;
        onAdded?.(index);
      } else {
        failed += 1;
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        firstError ??= data?.error ?? null;
        // Signed out mid-way: the rest would fail the same way.
        if (response.status === 401) break;
      }
    } catch {
      failed += 1;
    }
  }
  return { added, failed: plan.steps.length - added, firstError: failed ? firstError : null };
}

export function planAsText(plan: GeneratedPlan) {
  return [plan.title, "", ...plan.steps.map((step, index) => `${index + 1}. ${step.task}\n   ${step.detail}`)].join("\n");
}

/** A one-page PDF of the plan. jsPDF loads only when someone downloads. */
export async function downloadPlanPdf(plan: GeneratedPlan) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const margin = 56;
  const width = doc.internal.pageSize.getWidth() - margin * 2;
  const bottom = doc.internal.pageSize.getHeight() - margin;
  let y = margin;

  const ensureRoom = (needed: number) => {
    if (y + needed > bottom) {
      doc.addPage();
      y = margin;
    }
  };

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  for (const line of doc.splitTextToSize(plan.title, width) as string[]) {
    doc.text(line, margin, y);
    y += 24;
  }
  y += 6;

  plan.steps.forEach((step, index) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    const taskLines = doc.splitTextToSize(`${index + 1}. ${step.task}`, width) as string[];
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10.5);
    const detailLines = step.detail ? (doc.splitTextToSize(step.detail, width - 16) as string[]) : [];
    ensureRoom(taskLines.length * 16 + detailLines.length * 14 + 12);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    for (const line of taskLines) {
      doc.text(line, margin, y);
      y += 16;
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10.5);
    doc.setTextColor(80);
    for (const line of detailLines) {
      doc.text(line, margin + 16, y);
      y += 14;
    }
    doc.setTextColor(0);
    y += 12;
  });

  ensureRoom(24);
  doc.setFontSize(9);
  doc.setTextColor(120);
  doc.text("Made with the free AI task list generator at mate-e.com", margin, y + 8);

  const fileName = plan.title.replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "plan";
  doc.save(`${fileName}.pdf`);
}
