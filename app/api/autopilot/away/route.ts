import { NextResponse } from "next/server";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { awayView, markAwaySeen } from "@/lib/autopilotAway";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/autopilot/away — what Autopilot did, got ready and is working on in the last week ("While you were away").
export async function GET() {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    return NextResponse.json({ ok: true, ...(await awayView(userId)) });
  } catch (error) {
    console.error("[Autopilot] away GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load what Autopilot did." }, { status: 500 });
  }
}

// POST /api/autopilot/away { op: "seen" } — the user looked, so nothing is new any more.
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as { op?: unknown };
    if (body.op !== "seen") return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
    await markAwaySeen(userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[Autopilot] away POST failed:", error);
    return NextResponse.json({ ok: false, error: "Couldn't save that." }, { status: 500 });
  }
}
