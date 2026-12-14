import { NextResponse } from "next/server";
import { sendDueEmails } from "@/lib/outbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every 5 minutes: send the emails users scheduled for now or earlier.
export async function GET(request: Request) {
  const expectedSecret = process.env.CRON_SECRET;
  if (!expectedSecret || request.headers.get("authorization") !== `Bearer ${expectedSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const results = await sendDueEmails(new Date(), 50_000);
    return NextResponse.json({ ok: true, processed: results.length, sent: results.filter((result) => result === "sent").length });
  } catch (error) {
    console.error("[Outbox] cron failed:", error);
    return NextResponse.json({ ok: false, error: "Outbox run failed." }, { status: 500 });
  }
}
