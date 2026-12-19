import { NextResponse } from "next/server";
import { safeTimeZone } from "@/lib/assistant/time";
import { draftFollowUp, FollowUpError } from "@/lib/followUps";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/follow-ups/:id/draft — { timeZone?, tone?, instruction? } → { subject, message, mailto, tone, inThread, instruction }.
// A nudge, or with an instruction a reply saying that. Mate-E drafts; the user sends.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const draft = await draftFollowUp(userId, id, safeTimeZone(body.timeZone), body.tone, body.instruction);
    return NextResponse.json({ ok: true, ...draft });
  } catch (error) {
    if (error instanceof FollowUpError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[FollowUps] draft failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to draft that right now." }, { status: 500 });
  }
}
