import { NextResponse } from "next/server";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { latestUnseenReplies, unseenReplyCount } from "@/lib/replyAlerts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/follow-ups/alerts: how many replies from people the user is waiting on they haven't looked at
// (top-bar badge), and the newest few (in-app notice).
export async function GET() {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const [replies, latest] = await Promise.all([unseenReplyCount(userId), latestUnseenReplies(userId)]);
    return NextResponse.json({ ok: true, replies, latest });
  } catch (error) {
    console.error("[FollowUps] alerts failed:", error);
    return NextResponse.json({ ok: false, replies: 0 }, { status: 500 });
  }
}
