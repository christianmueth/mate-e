import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { PlanProjectError, resolvePlanProject } from "@/lib/planProject";
import { safeTimeZone } from "@/lib/assistant/time";
import { generatePlan, PlanError } from "@/lib/plans";
import { getTutorChatEntitlement } from "@/lib/subscriptionAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/plans — { objective, notes?, deadline?, timeZone, projectId? | newProjectTitle? }
// returns a plan proposal.
// Nothing is saved until the user applies it (POST /api/plans/apply).
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const entitlement = await getTutorChatEntitlement(clerkUserId);
    if (entitlement.locked) {
      return NextResponse.json({ ok: false, error: entitlement.message, code: "SUBSCRIPTION_REQUIRED" }, { status: 402 });
    }

    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const { project, isNew } = await resolvePlanProject(user.id, body, { allowCreate: false });
    const plan = await generatePlan({
      userId: user.id,
      projectId: project.id,
      objective: typeof body.objective === "string" ? body.objective : "",
      notes: typeof body.notes === "string" ? body.notes : "",
      deadline: typeof body.deadline === "string" ? body.deadline : null,
      timeZone: safeTimeZone(body.timeZone),
      newProjectTitle: isNew && typeof body.newProjectTitle === "string" ? body.newProjectTitle : null,
    });
    return NextResponse.json({ ok: true, plan });
  } catch (error) {
    if (error instanceof PlanProjectError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    if (error instanceof PlanError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Plans] generate failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to build a plan right now." }, { status: 500 });
  }
}
