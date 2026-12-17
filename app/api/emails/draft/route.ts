import { NextResponse } from "next/server";
import { safeTimeZone } from "@/lib/assistant/time";
import { draftNewEmail, EmailDraftError } from "@/lib/emailDrafts";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/emails/draft — { to?, contactName?, about, timeZone? } → { subject, body }. Mate-E drafts; the user reviews and sends.
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json({ ok: true, ...(await draftNewEmail(userId, body, safeTimeZone(body.timeZone))) });
  } catch (error) {
    if (error instanceof EmailDraftError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Emails] draft failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to draft that right now." }, { status: 500 });
  }
}
