import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { checkGmailReplies, connectGmail, disconnectGmail, gmailAccess, gmailStatus } from "@/lib/gmail";
import { discoverFollowUps, setDiscovery, SuggestionError } from "@/lib/gmailDiscovery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function routeUser() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return null;
  const user = await safeUpsertUser(clerkUserId, { id: true });
  return user ? { userId: user.id, clerkUserId } : null;
}

// GET /api/gmail: whether Gmail is available, connected, and which scopes to ask Google for.
export async function GET() {
  const user = await routeUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await gmailStatus(user.userId, user.clerkUserId)) });
  } catch (error) {
    console.error("[Gmail] status failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load Gmail status." }, { status: 500 });
  }
}

// POST /api/gmail: { action: "connect" } after Google's consent screen, { action: "check" } for replies now,
// { action: "suggest", enabled } to turn suggestions from sent mail on or off, or { action: "scan" } to look now.
export async function POST(request: Request) {
  const user = await routeUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
  const access = await gmailAccess(user.clerkUserId, user.userId);
  if (access === "upgrade") return NextResponse.json({ ok: false, error: "Gmail for follow-ups is included with Premium." }, { status: 402 });
  if (access !== "allowed") return NextResponse.json({ ok: false, error: "Gmail isn't available for this account yet." }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { action?: unknown; enabled?: unknown };
  try {
    if (body.action === "connect") {
      const result = await connectGmail(user.userId, user.clerkUserId);
      if (!result.ok) {
        const error = result.status === "not_connected" ? "Google wasn't connected." : "Mate-E doesn't have permission to read your email and send from Gmail yet.";
        return NextResponse.json({ ok: false, status: result.status, error }, { status: 409 });
      }
      return NextResponse.json({ ok: true, account: result.account, replies: result.check.replies });
    }
    if (body.action === "check") {
      const result = await checkGmailReplies(user.userId, user.clerkUserId, new Date());
      if (result.status === "skipped") return NextResponse.json({ ok: false, status: result.status, error: "Mate-E is already checking Gmail. Try again in a few seconds." }, { status: 409 });
      if (result.status === "needs_auth") return NextResponse.json({ ok: false, status: result.status, error: "Gmail needs your permission again. Reconnect it in the Email card." }, { status: 409 });
      if (result.status === "error") return NextResponse.json({ ok: false, status: result.status, error: "Gmail didn't answer. Try again in a minute." }, { status: 502 });
      return NextResponse.json({ ok: true, ...result });
    }
    if (body.action === "suggest") return NextResponse.json({ ok: true, ...(await setDiscovery(user.userId, user.clerkUserId, body.enabled === true)) });
    if (body.action === "scan") return NextResponse.json({ ok: true, found: await discoverFollowUps(user.userId, user.clerkUserId) });
    return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (error) {
    if (error instanceof SuggestionError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Gmail] action failed:", error);
    return NextResponse.json({ ok: false, error: "Gmail didn't respond. Try again." }, { status: 502 });
  }
}

// DELETE /api/gmail: stop using Gmail.
export async function DELETE() {
  const user = await routeUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
  await disconnectGmail(user.userId);
  return NextResponse.json({ ok: true });
}
