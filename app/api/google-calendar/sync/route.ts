import { NextResponse } from "next/server";
import { googleCalendarUser } from "@/lib/googleCalendarApi";
import { syncGoogleCalendar } from "@/lib/googleCalendarSync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/google-calendar/sync: sync now. { sync: { pushed, pulled, removed, status } }
export async function POST() {
  const user = await googleCalendarUser();
  if ("error" in user) return NextResponse.json({ ok: false, error: user.error }, { status: user.status });
  const sync = await syncGoogleCalendar(user.userId);
  return NextResponse.json({ ok: true, sync });
}
