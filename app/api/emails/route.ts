import { NextResponse } from "next/server";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { composeEmail, deckEmailState, OutboxError, trackSentElsewhere, type ComposeAction } from "@/lib/outbox";
import { GmailError } from "@/lib/gmail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ACTIONS: ComposeAction[] = ["send", "schedule", "draft"];

function failure(error: unknown, fallback: string) {
  if (error instanceof OutboxError || error instanceof GmailError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  console.error("[Emails]", fallback, error instanceof Error ? error.message : error);
  return NextResponse.json({ ok: false, error: fallback }, { status: 502 });
}

// GET /api/emails?deckId= — for a "Draft this" email: its pending or last sent message and who to send it to.
export async function GET(request: Request) {
  const userId = await getRouteUserId();
  if (!userId) return unauthorizedResponse();
  const deckId = new URL(request.url).searchParams.get("deckId");
  if (!deckId) return NextResponse.json({ ok: false, error: "deckId is required." }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await deckEmailState(userId, deckId)) });
  } catch (error) {
    return failure(error, "Unable to load that email.");
  }
}

// POST /api/emails — { action: "send" | "schedule" | "draft", followUpId? | deckId? | standalone: true, to, subject, body, sendAt?, checkBackDays?, contactName? }.
// Only ever called when the user presses Send, Schedule or Save to Gmail drafts.
// { action: "track", to, contactName?, subject?, checkBackDays? }: the user sent it from their own mail app; wait for the reply.
export async function POST(request: Request) {
  const userId = await getRouteUserId();
  if (!userId) return unauthorizedResponse();
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.action === "track") {
    try {
      return NextResponse.json({ ok: true, ...(await trackSentElsewhere(userId, body)) });
    } catch (error) {
      return failure(error, "Couldn't start waiting for that reply.");
    }
  }
  const action = ACTIONS.includes(body.action as ComposeAction) ? (body.action as ComposeAction) : null;
  if (!action) return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await composeEmail(userId, { ...body, action })) });
  } catch (error) {
    return failure(error, "Gmail didn't respond. Try again.");
  }
}
