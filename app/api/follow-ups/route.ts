import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { createFollowUp, FollowUpError, followUpForClient, followUpSelect, unseenGmailReplies } from "@/lib/followUps";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { hearBackGoal, pendingForFollowUps } from "@/lib/outbox";
import { pendingSuggestions } from "@/lib/gmailDiscovery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/follow-ups?scope=project|all — open follow-ups, due ones first (each with any nudge scheduled to send),
// plus replies found in Gmail not yet seen and follow-ups suggested from sent mail.
export async function GET(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const all = new URL(request.url).searchParams.get("scope") === "all";
    const projectId = all ? null : (await getActiveWorkspaceProject(userId)).id;
    const items = await prisma.followUp.findMany({
      where: { userId, deletedAt: null, status: { in: ["WAITING", "DUE"] }, task: { deletedAt: null, ...(projectId ? { projectId } : {}) } },
      orderBy: { waitUntil: "asc" },
      take: 100,
      select: followUpSelect,
    });
    const [replies, pending, suggestions] = await Promise.all([
      unseenGmailReplies(userId, projectId),
      pendingForFollowUps(userId, items.map((item) => item.id)),
      pendingSuggestions(userId),
    ]);
    const now = new Date();
    return NextResponse.json({
      ok: true,
      followUps: items.map((item) => ({ ...followUpForClient(item, now), outgoing: pending.get(item.id) ?? null })),
      replies: replies.map((item) => followUpForClient(item, now)),
      suggestions,
    });
  } catch (error) {
    console.error("[FollowUps] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load follow-ups." }, { status: 500 });
  }
}

// POST /api/follow-ups — { taskId, contactName, contactEmail?, channel?, waitDays? | waitUntil? }, or { newGoal: true, about? }
// instead of taskId: a "Hear back from Dana: about" goal in the current project is made for it.
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.newGoal === true && typeof body.taskId !== "string") {
      const name = typeof body.contactName === "string" ? body.contactName.trim().slice(0, 120) : "";
      if (!name) return NextResponse.json({ ok: false, error: "Say who you're waiting on." }, { status: 400 });
      const about = typeof body.about === "string" ? body.about.replace(/\s+/g, " ").trim().slice(0, 120) : "";
      const taskId = await hearBackGoal(userId, name, about);
      try {
        const { followUp } = await createFollowUp(userId, { ...body, taskId, contactName: name, via: "app" });
        return NextResponse.json({ ok: true, followUp: followUpForClient(followUp) }, { status: 201 });
      } catch (error) {
        await prisma.planTask.deleteMany({ where: { id: taskId, userId } }).catch(() => undefined);
        throw error;
      }
    }
    if (typeof body.taskId !== "string") return NextResponse.json({ ok: false, error: "Pick a task." }, { status: 400 });
    const { followUp } = await createFollowUp(userId, { ...body, taskId: body.taskId, contactName: body.contactName, via: "app" });
    return NextResponse.json({ ok: true, followUp: followUpForClient(followUp) }, { status: 201 });
  } catch (error) {
    if (error instanceof FollowUpError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[FollowUps] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to save that follow-up." }, { status: 500 });
  }
}
