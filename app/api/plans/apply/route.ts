import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { PlanProjectError, resolvePlanProject } from "@/lib/planProject";
import { safeTimeZone } from "@/lib/assistant/time";
import { applyPlan, normalizeDue, PlanError } from "@/lib/plans";
import { syncGoogleSoon } from "@/lib/googleCalendarSync";
import { extractMemoriesInBackground } from "@/lib/projectMemory";
import { linkProjectToGoal } from "@/lib/goals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/plans/apply — { title, runId, tasks, timeZone, projectId? | newProjectTitle?,
// goal?, deadline?, goalId? } saves the reviewed plan as tasks and calendar blocks in that project.
// Returns the action id so the user can undo it, and the project it went to.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const tasks = Array.isArray(body.tasks) ? body.tasks : [];
    const titled = tasks.some((task) => task && typeof task === "object" && typeof (task as { title?: unknown }).title === "string" && (task as { title: string }).title.trim());
    if (!titled) return NextResponse.json({ ok: false, error: "Keep at least one task." }, { status: 400 });
    const deadlineKey = normalizeDue(body.deadline);
    const deadline = deadlineKey ? new Date(`${deadlineKey.slice(0, 10)}T12:00:00Z`) : null;
    const { project, created } = await resolvePlanProject(user.id, body, {
      allowCreate: true,
      goal: typeof body.goal === "string" ? body.goal : null,
      targetDate: deadline,
    });
    const active = await getActiveWorkspaceProject(user.id);
    const result = await applyPlan(
      { userId: user.id, projectId: project.id, projectTitle: project.title, timeZone: safeTimeZone(body.timeZone), email: null },
      {
        title: body.title,
        runId: body.runId,
        tasks,
        createdProjectId: created ? project.id : null,
        deadline: deadlineKey,
        parent: typeof body.taskId === "string" && body.taskId && !created
          ? { id: body.taskId }
          : typeof body.newTaskTitle === "string" && body.newTaskTitle.trim()
            ? { title: body.newTaskTitle, notes: typeof body.newTaskNotes === "string" ? body.newTaskNotes : undefined, due: typeof body.deadline === "string" ? body.deadline : null }
            : null,
      }
    );
    const keptTitles = tasks
      .map((task) => (task && typeof task === "object" && typeof (task as { title?: unknown }).title === "string" ? (task as { title: string }).title.trim() : ""))
      .filter(Boolean);
    extractMemoriesInBackground({
      userId: user.id,
      projectId: project.id,
      sourceRef: `plan:${typeof body.runId === "string" ? body.runId : project.id}`,
      text: [
        `The user accepted a generated plan${typeof body.title === "string" && body.title.trim() ? ` "${body.title.trim().slice(0, 160)}"` : ""}.`,
        typeof body.goal === "string" && body.goal.trim() ? `Goal they gave: ${body.goal.trim().slice(0, 600)}` : "",
        typeof body.deadline === "string" && body.deadline ? `Deadline: ${body.deadline}` : "",
        `Tasks kept: ${keptTitles.slice(0, 12).join("; ").slice(0, 1200)}`,
      ].filter(Boolean).join("\n"),
    });
    // Planned from a goal: this project becomes one of the goal's milestones.
    if (typeof body.goalId === "string" && body.goalId) {
      await linkProjectToGoal(user.id, project.id, body.goalId).catch(() => undefined);
    }
    if (result.blockCount) syncGoogleSoon(user.id);
    return NextResponse.json({ ok: true, ...result, project: { id: project.id, title: project.title, created, active: project.id === active.id } });
  } catch (error) {
    if (error instanceof PlanProjectError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    if (error instanceof PlanError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Plans] apply failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to save the plan right now." }, { status: 500 });
  }
}
