import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { runAfterResponse, track } from "@/lib/analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PATCH /api/briefings/:id — { dismissed: true } hides the card; { seen: true } records an in-app open.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await getRouteUserId();
  if (!userId) return unauthorizedResponse();
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const now = new Date();
  if (body.dismissed === true) {
    await prisma.scheduledRun.updateMany({ where: { id, userId }, data: { dismissedAt: now } });
  } else if (body.seen === true) {
    const seen = await prisma.scheduledRun.updateMany({ where: { id, userId, openedAt: null }, data: { openedAt: now } });
    if (seen.count) {
      const run = await prisma.scheduledRun.findUnique({ where: { id }, select: { kind: true } });
      runAfterResponse(() => track(userId, "briefing_opened", { properties: { kind: run?.kind ?? null, via: "app" } }));
    }
  }
  return NextResponse.json({ ok: true });
}
