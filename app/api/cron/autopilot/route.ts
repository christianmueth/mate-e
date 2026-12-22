import { NextResponse } from "next/server";
import { processRecoveryQueue } from "@/lib/recovery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every 5 minutes: Autopilot's work queue. Drafts follow-ups and finds work that doesn't need a
// missing reply, in the background, then emails "a goal is at risk" alerts whose drafts are ready.
export async function GET(request: Request) {
  const expectedSecret = process.env.CRON_SECRET;
  if (!expectedSecret || request.headers.get("authorization") !== `Bearer ${expectedSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json({ ok: true, ...(await processRecoveryQueue(50_000)) });
  } catch (error) {
    console.error("[Autopilot] queue cron failed:", error);
    return NextResponse.json({ ok: false, error: "Autopilot queue failed." }, { status: 500 });
  }
}
