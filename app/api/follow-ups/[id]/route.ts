import { NextResponse } from "next/server";
import { completeFromReply, dismissGmailReply, FollowUpError, taskFromReply, followUpForClient, reopenFollowUp, rescheduleFollowUp, resolveFollowUp, restoreFollowUp, type FollowUpOutcome } from "@/lib/followUps";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OUTCOMES: FollowUpOutcome[] = ["replied", "nudge", "drop"];

// PATCH /api/follow-ups/:id — { action: "replied" | "nudge" | "drop", days?, waitUntil? }, { action: "undo", before },
// { action: "reschedule", waitUntil? | days? } (remind me at another time),
// or for replies found in Gmail { action: "dismiss" } (seen it) / { action: "reopen" } (not a reply) /
// { action: "complete_goal" } (it settled it) / { action: "add_task" } (do what they asked).
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.action === "undo") {
      await restoreFollowUp(userId, id, (body.before ?? {}) as Record<string, string>);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "dismiss") {
      await dismissGmailReply(userId, id);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "complete_goal") return NextResponse.json({ ok: true, ...(await completeFromReply(userId, id)) });
    if (body.action === "add_task") return NextResponse.json({ ok: true, ...(await taskFromReply(userId, id)) });
    if (body.action === "reschedule") {
      const { followUp, before } = await rescheduleFollowUp(userId, id, { waitUntil: body.waitUntil, waitDays: body.days });
      return NextResponse.json({ ok: true, followUp: followUpForClient(followUp), before });
    }
    if (body.action === "reopen") {
      const followUp = await reopenFollowUp(userId, id, Number(body.days) || 3);
      return NextResponse.json({ ok: true, followUp: followUpForClient(followUp) });
    }
    const action = OUTCOMES.includes(body.action as FollowUpOutcome) ? (body.action as FollowUpOutcome) : null;
    if (!action) return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
    const { followUp, before } = await resolveFollowUp(userId, id, action, Number(body.days) || 3, body.waitUntil);
    return NextResponse.json({ ok: true, followUp: followUpForClient(followUp), before });
  } catch (error) {
    if (error instanceof FollowUpError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[FollowUps] PATCH failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to update that follow-up." }, { status: 500 });
  }
}
