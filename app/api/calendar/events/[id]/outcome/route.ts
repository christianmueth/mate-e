import { NextResponse } from "next/server";
import { OutcomeError, setEventOutcome } from "@/lib/projectGoals";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { wakeAutopilotSoon } from "@/lib/autopilot";
import { markGoalChanged } from "@/lib/goalBrief";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PATCH /api/calendar/events/:id/outcome — { date: "YYYY-MM-DD", outcome: "done" | "missed" | null }
// checks off one event (one occurrence of the event, by its local date).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as { date?: unknown; outcome?: unknown };
    if (body.outcome !== null && body.outcome !== "done" && body.outcome !== "missed") {
      return NextResponse.json({ ok: false, error: "outcome must be done, missed or null." }, { status: 400 });
    }
    const result = await setEventOutcome(userId, id, typeof body.date === "string" ? body.date : "", body.outcome);
    // A missed session can leave its goal with nothing ahead: Autopilot rechecks soon.
    if (body.outcome === "missed") wakeAutopilotSoon(userId);
    // A session done or missed changes where its goal stands, and maybe what it needs next.
    if (body.outcome) await markGoalChanged(userId, result.taskId);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof OutcomeError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Calendar] outcome failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to save that." }, { status: 500 });
  }
}
