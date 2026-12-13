import { NextResponse } from "next/server";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { deleteGoal, GoalError, updateGoal } from "@/lib/goals";
import { runAfterResponse, track } from "@/lib/analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PATCH /api/goals/:id — { title?, why?, targetDate?, metric?, status?, projectIds? }
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const { goal, before } = await updateGoal(userId, id, body);
    if (goal.status !== before.status) {
      runAfterResponse(() => track(userId, "goal_status_changed", { properties: { status: goal.status } }));
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof GoalError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Goals] PATCH failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to update the goal." }, { status: 500 });
  }
}

// DELETE /api/goals/:id — remove the goal; its projects stay and are unlinked.
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    await deleteGoal(userId, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof GoalError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Goals] DELETE failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to remove the goal." }, { status: 500 });
  }
}
