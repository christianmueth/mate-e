import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { safeTimeZone } from "@/lib/assistant/time";
import { applyPlan, PlanError } from "@/lib/plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/plans/apply — { title, runId, tasks, timeZone } saves the reviewed plan as
// tasks and calendar blocks. Returns the action id so the user can undo it.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const project = await getActiveWorkspaceProject(user.id);
    const result = await applyPlan(
      { userId: user.id, projectId: project.id, projectTitle: project.title, timeZone: safeTimeZone(body.timeZone), email: null },
      { title: body.title, runId: body.runId, tasks: body.tasks }
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof PlanError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Plans] apply failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to save the plan right now." }, { status: 500 });
  }
}
