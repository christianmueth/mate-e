import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { canUseCalendarTest, getCalendarOverview } from "@/lib/googleCalendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/calendar-test: the signed-in developer's Google calendars and next two weeks of
// events, read-only. Returns event data only; OAuth tokens stay on the server.
export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
  // Anyone else sees the same response as a page that doesn't exist.
  if (!(await canUseCalendarTest(userId))) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
  const overview = await getCalendarOverview(userId);
  return NextResponse.json({ ok: true, overview }, { headers: { "Cache-Control": "no-store" } });
}
