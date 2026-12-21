import { NextResponse } from "next/server";
import { remindDueTrials } from "@/lib/betaReminders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Hourly: remind beta testers whose trial ends within three days.
export async function GET(request: Request) {
  const expectedSecret = process.env.CRON_SECRET;
  if (!expectedSecret || request.headers.get("authorization") !== `Bearer ${expectedSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json({ ok: true, ...(await remindDueTrials()) });
  } catch (error) {
    console.error("[BetaTrials] cron failed:", error);
    return NextResponse.json({ ok: false, error: "Beta trial reminders failed." }, { status: 500 });
  }
}
