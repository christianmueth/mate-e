import { NextResponse } from "next/server";
import { googleCalendarUser } from "@/lib/googleCalendarApi";
import { connectGoogleCalendar } from "@/lib/googleCalendarSync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/google-calendar/connect: after Google's consent screen, start syncing.
export async function POST() {
  const user = await googleCalendarUser();
  if ("error" in user) return NextResponse.json({ ok: false, error: user.error }, { status: user.status });
  const result = await connectGoogleCalendar(user.userId, user.clerkUserId);
  if (!result.ok) {
    const error = result.status === "not_connected" ? "Google wasn't connected." : "Mate-E doesn't have permission to manage your calendar events yet.";
    return NextResponse.json({ ok: false, status: result.status, error }, { status: 409 });
  }
  return NextResponse.json({ ok: true, account: result.account, sync: result.result });
}
