import { NextResponse } from "next/server";
import { checkDueGmail } from "@/lib/gmail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every 15 minutes: look for replies to email follow-ups of users who connected Gmail.
export async function GET(request: Request) {
  const expectedSecret = process.env.CRON_SECRET;
  if (!expectedSecret || request.headers.get("authorization") !== `Bearer ${expectedSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const results = await checkDueGmail(new Date(), 50_000);
    return NextResponse.json({ ok: true, checked: results.length, results });
  } catch (error) {
    console.error("[Gmail] cron failed:", error);
    return NextResponse.json({ ok: false, error: "Gmail check failed." }, { status: 500 });
  }
}
