import { NextResponse } from "next/server";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { followedUpElsewhere, inboxView, InboxError, sendFollowUp } from "@/lib/inbox";
import { OutboxError } from "@/lib/outbox";
import { GmailError } from "@/lib/gmail";
import { FollowUpError } from "@/lib/followUps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/inbox — every decision waiting for the user, and the work Mate-E is doing in the background.
export async function GET() {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    return NextResponse.json({ ok: true, ...(await inboxView(userId)) });
  } catch (error) {
    console.error("[Inbox] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load your inbox." }, { status: 500 });
  }
}

// POST /api/inbox — { op: "send", stepId, subject, body, to? }: send a follow-up Autopilot wrote (when the user presses Send; Autopilot sends one itself only with the user's permission, see lib/autopilotWork.ts sendIfAllowed).
// { op: "elsewhere", stepId }: the user followed up some other way; wait for the reply again.
export async function POST(request: Request) {
  const userId = await getRouteUserId();
  if (!userId) return unauthorizedResponse();
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const stepId = typeof body.stepId === "string" ? body.stepId : "";
  if (!stepId) return NextResponse.json({ ok: false, error: "stepId is required." }, { status: 400 });
  try {
    if (body.op === "send") return NextResponse.json({ ok: true, ...(await sendFollowUp(userId, stepId, body)) });
    if (body.op === "elsewhere") return NextResponse.json({ ok: true, ...(await followedUpElsewhere(userId, stepId)) });
    return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (error) {
    if (error instanceof InboxError || error instanceof OutboxError || error instanceof GmailError || error instanceof FollowUpError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error("[Inbox] POST failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "That didn't go through. Try again." }, { status: 502 });
  }
}
