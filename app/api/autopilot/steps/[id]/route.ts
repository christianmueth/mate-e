import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { safeTimeZone } from "@/lib/assistant/time";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { actOnStep, AutopilotError } from "@/lib/autopilot";
import { TaskError } from "@/lib/tasks";
import { FollowUpError } from "@/lib/followUps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIONS = ["apply", "skip", "undo"] as const;
type Action = (typeof ACTIONS)[number];

// POST /api/autopilot/steps/:id { action: "apply" | "skip" | "undo", tz? } — the user's answer to one fix.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; tz?: unknown };
    const action = ACTIONS.includes(body.action as Action) ? (body.action as Action) : null;
    if (!action) return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
    const fallback = await prisma.scheduledInstruction.findFirst({ where: { userId, kind: "briefing", deletedAt: null }, select: { timeZone: true } });
    const timeZone = safeTimeZone(typeof body.tz === "string" ? body.tz : fallback?.timeZone);
    const result = await actOnStep(userId, id, action, timeZone);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AutopilotError || error instanceof TaskError || error instanceof FollowUpError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Autopilot] step action failed:", error);
    return NextResponse.json({ ok: false, error: "That didn't work. Try again." }, { status: 500 });
  }
}
