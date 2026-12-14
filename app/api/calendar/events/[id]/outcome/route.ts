import { NextResponse } from "next/server";
import { OutcomeError, setEventOutcome } from "@/lib/projectGoals";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PATCH /api/calendar/events/:id/outcome — { date: "YYYY-MM-DD", outcome: "done" | "missed" | null }
// checks off one session (one occurrence of the event, by its local date).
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
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof OutcomeError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Calendar] outcome failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to save that." }, { status: 500 });
  }
}
