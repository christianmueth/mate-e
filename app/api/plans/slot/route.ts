import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { safeTimeZone } from "@/lib/assistant/time";
import { findPlanSlot } from "@/lib/plans";
import { PlanProjectError, resolvePlanProject } from "@/lib/planProject";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/plans/slot — { estimateMinutes, due?, deadline?, reserved: [{start, end}], timeZone,
// projectId? | newProjectTitle? } finds a free work block for one task in a draft plan.
// Returns { block: { start, end } | null } in local time. Saves nothing.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const { project } = await resolvePlanProject(user.id, body, { allowCreate: false });
    const block = await findPlanSlot(
      { userId: user.id, projectId: project.id, projectTitle: project.title, timeZone: safeTimeZone(body.timeZone), email: null },
      { estimateMinutes: body.estimateMinutes, due: body.due, deadline: body.deadline, reserved: body.reserved }
    );
    return NextResponse.json({ ok: true, block });
  } catch (error) {
    if (error instanceof PlanProjectError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Plans] slot failed:", error);
    return NextResponse.json({ ok: false, error: "Couldn't find a free time right now." }, { status: 500 });
  }
}
