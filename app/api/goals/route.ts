import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { safeTimeZone } from "@/lib/assistant/time";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { createGoal, GoalError, listGoals } from "@/lib/goals";
import { instructionForClient } from "@/lib/scheduledRuns";
import { runAfterResponse, track } from "@/lib/analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function payload(userId: string) {
  const [goals, projects, review] = await Promise.all([
    listGoals(userId, { includeClosed: true }),
    prisma.workspaceProject.findMany({
      where: { userId, deletedAt: null },
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: { id: true, title: true, goalId: true },
    }),
    prisma.scheduledInstruction.findFirst({ where: { userId, kind: "weekly_review", deletedAt: null }, orderBy: { createdAt: "asc" } }),
  ]);
  return { goals, projects, review: review ? instructionForClient(review) : null };
}

// GET /api/goals — goals with progress (active first), the user's projects for linking,
// and the weekly review instruction.
export async function GET() {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    return NextResponse.json({ ok: true, ...(await payload(userId)) });
  } catch (error) {
    console.error("[Goals] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load your goals." }, { status: 500 });
  }
}

// POST /api/goals — { title, why?, targetDate? (YYYY-MM-DD), metric?, projectIds?, timeZone? }
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const goal = await createGoal(userId, body, body.timeZone ? safeTimeZone(body.timeZone) : null);
    runAfterResponse(() => track(userId, "goal_created", { properties: { hasTarget: Boolean(goal.targetDate), projects: Array.isArray(body.projectIds) ? body.projectIds.length : 0 } }));
    return NextResponse.json({ ok: true, goalId: goal.id, ...(await payload(userId)) }, { status: 201 });
  } catch (error) {
    if (error instanceof GoalError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Goals] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to save the goal." }, { status: 500 });
  }
}
