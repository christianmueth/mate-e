import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { PlanProjectError, resolvePlanProject } from "@/lib/planProject";
import { safeTimeZone } from "@/lib/assistant/time";
import { applyPlan, PlanError } from "@/lib/plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/plans/apply — { title, runId, tasks, timeZone, projectId? | newProjectTitle?,
// goal?, deadline? } saves the reviewed plan as tasks and calendar blocks in that project.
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
    const deadline = typeof body.deadline === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.deadline) ? new Date(`${body.deadline}T12:00:00Z`) : null;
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
        parent: typeof body.taskId === "string" && body.taskId && !created
          ? { id: body.taskId }
          : typeof body.newTaskTitle === "string" && body.newTaskTitle.trim()
            ? { title: body.newTaskTitle, notes: typeof body.newTaskNotes === "string" ? body.newTaskNotes : undefined, due: typeof body.deadline === "string" ? body.deadline : null }
            : null,
      }
    );
    return NextResponse.json({ ok: true, ...result, project: { id: project.id, title: project.title, created, active: project.id === active.id } });
  } catch (error) {
    if (error instanceof PlanProjectError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    if (error instanceof PlanError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Plans] apply failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to save the plan right now." }, { status: 500 });
  }
}
