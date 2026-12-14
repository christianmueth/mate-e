import { NextResponse } from "next/server";
import { processAgentJobs } from "@/lib/agents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Every 5 minutes: continue background jobs that are new or whose last run stopped.
export async function GET(request: Request) {
  const expectedSecret = process.env.CRON_SECRET;
  if (!expectedSecret || request.headers.get("authorization") !== `Bearer ${expectedSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json({ ok: true, ...(await processAgentJobs(100_000)) });
  } catch (error) {
    console.error("[Agents] cron failed:", error);
    return NextResponse.json({ ok: false, error: "Background jobs failed." }, { status: 500 });
  }
}
