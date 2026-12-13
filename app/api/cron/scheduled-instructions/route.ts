import { NextResponse } from "next/server";
import { processDueInstructions } from "@/lib/scheduledRuns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every 15 minutes: run scheduled instructions (briefings and custom ones) that are due.
export async function GET(request: Request) {
  const expectedSecret = process.env.CRON_SECRET;
  if (!expectedSecret || request.headers.get("authorization") !== `Bearer ${expectedSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const summary = await processDueInstructions(new Date(), 45_000);
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    console.error("[ScheduledInstructions] failed:", error);
    return NextResponse.json({ ok: false, error: "Scheduled instructions failed." }, { status: 500 });
  }
}
