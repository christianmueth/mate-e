import { NextResponse } from "next/server";
import { contactQuery, emailContacts } from "@/lib/emailContacts";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// GET /api/emails/contacts[?q=dan] — people to suggest in the "To" box: names and addresses only.
export async function GET(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const raw = new URL(request.url).searchParams.get("q");
    const query = raw ? contactQuery(raw) : null;
    if (raw && !query) return NextResponse.json({ ok: true, contacts: [], gmail: false });
    const result = await emailContacts(userId, query);
    return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[Emails] contacts failed:", error);
    return NextResponse.json({ ok: false, error: "Couldn't load contacts." }, { status: 500 });
  }
}
