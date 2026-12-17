import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { chooseFollowUpThread, followUpThreadChoices, gmailAccess, GmailError, saveFollowUpDraft, summarizeFollowUpThread } from "@/lib/gmail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/follow-ups/:id/gmail: { action: "summary" }, { action: "save_draft", subject, message },
// { action: "threads" } (recent threads with this person) or { action: "choose_thread", threadId | null }.
// Saving makes a Gmail draft; the user sends it from Gmail.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
  const user = await safeUpsertUser(clerkUserId, { id: true });
  if (!user) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
  if ((await gmailAccess(clerkUserId, user.id)) !== "allowed") return NextResponse.json({ ok: false, error: "Gmail isn't available for this account." }, { status: 403 });
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { action?: unknown; subject?: unknown; message?: unknown; threadId?: unknown };
  try {
    if (body.action === "summary") return NextResponse.json({ ok: true, ...(await summarizeFollowUpThread(user.id, id)) });
    if (body.action === "save_draft") return NextResponse.json({ ok: true, ...(await saveFollowUpDraft(user.id, id, body)) });
    if (body.action === "threads") return NextResponse.json({ ok: true, ...(await followUpThreadChoices(user.id, id)) });
    if (body.action === "choose_thread") return NextResponse.json({ ok: true, ...(await chooseFollowUpThread(user.id, id, body.threadId)) });
    return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (error) {
    if (error instanceof GmailError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Gmail] follow-up action failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "Gmail didn't respond. Try again." }, { status: 502 });
  }
}
