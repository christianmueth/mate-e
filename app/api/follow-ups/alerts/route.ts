import { NextResponse } from "next/server";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { unseenReplyCount } from "@/lib/replyAlerts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/follow-ups/alerts: how many replies from people the user is waiting on they haven't looked at (top-bar badge).
export async function GET() {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    return NextResponse.json({ ok: true, replies: await unseenReplyCount(userId) });
  } catch (error) {
    console.error("[FollowUps] alerts failed:", error);
    return NextResponse.json({ ok: false, replies: 0 }, { status: 500 });
  }
}
