import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";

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
    await prisma.scheduledRun.updateMany({ where: { id, userId, openedAt: null }, data: { openedAt: now } });
  }
  return NextResponse.json({ ok: true });
}
