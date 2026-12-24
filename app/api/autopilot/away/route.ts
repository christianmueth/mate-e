import { NextResponse } from "next/server";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { awayView, clearAway, hideAwayItem, markAwaySeen } from "@/lib/autopilotAway";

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

// POST /api/autopilot/away { op: "seen" | "clear" | "hide", key? } — the user looked, so nothing is new any more.
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as { op?: unknown; key?: unknown };
    if (body.op === "seen") await markAwaySeen(userId);
    else if (body.op === "clear") await clearAway(userId);
    else if (body.op === "hide" && typeof body.key === "string" && body.key && body.key.length <= 200) await hideAwayItem(userId, body.key);
    else return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[Autopilot] away POST failed:", error);
    return NextResponse.json({ ok: false, error: "Couldn't save that." }, { status: 500 });
  }
}
