import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { safeTimeZone } from "@/lib/assistant/time";
import { AgentError, listAgentJobs, runAgentJob, startAgentJob } from "@/lib/agents";
import { runAfterResponse, track } from "@/lib/analytics";
import { getTutorChatEntitlement } from "@/lib/subscriptionAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function currentUser() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return null;
  const user = await safeUpsertUser(clerkUserId, { id: true });
  return user ? { id: user.id, clerkUserId } : null;
}

// GET /api/agents — background jobs in the active project (running ones and the last two weeks).
export async function GET() {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const project = await getActiveWorkspaceProject(user.id);
    return NextResponse.json({ ok: true, jobs: await listAgentJobs(user.id, project.id) });
  } catch (error) {
    console.error("[Agents] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load background jobs." }, { status: 500 });
  }
}

// POST /api/agents — { instruction, goalId?, presentation?, timeZone? } starts a background job in the active
// project. Counts as one AI request; its own model calls run as background work.
export async function POST(request: Request) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const entitlement = await getTutorChatEntitlement(user.clerkUserId);
    if (entitlement.locked) return NextResponse.json({ ok: false, error: entitlement.message, code: "SUBSCRIPTION_REQUIRED" }, { status: 402 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const project = await getActiveWorkspaceProject(user.id);
    const jobId = await startAgentJob(user.id, {
      projectId: project.id,
      instruction: typeof body.instruction === "string" ? body.instruction : "",
      goalId: typeof body.goalId === "string" && body.goalId ? body.goalId : null,
      presentation: body.presentation === true,
      timeZone: safeTimeZone(body.timeZone),
    });
    runAfterResponse(() => track(user.id, "ai_request", { projectId: project.id, properties: { feature: "agent_job" } }));
    // Start right away; the cron continues it if this run runs out of time.
    runAfterResponse(() => runAgentJob(jobId, { budgetMs: 100_000 }));
    return NextResponse.json({ ok: true, jobId, jobs: await listAgentJobs(user.id, project.id) }, { status: 201 });
  } catch (error) {
    if (error instanceof AgentError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Agents] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to start the job." }, { status: 500 });
  }
}
