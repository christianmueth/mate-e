import { NextResponse } from "next/server";
import { syncDueConnections } from "@/lib/googleCalendarSync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every 10 minutes: two-way sync for connected Google Calendars that haven't synced lately.
export async function GET(request: Request) {
  const expectedSecret = process.env.CRON_SECRET;
  if (!expectedSecret || request.headers.get("authorization") !== `Bearer ${expectedSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const results = await syncDueConnections(new Date(), 50_000);
    return NextResponse.json({ ok: true, synced: results.length, results: results.map((item) => item.status) });
  } catch (error) {
    console.error("[GoogleCalendarSync] cron failed:", error);
    return NextResponse.json({ ok: false, error: "Google Calendar sync failed." }, { status: 500 });
  }
}
