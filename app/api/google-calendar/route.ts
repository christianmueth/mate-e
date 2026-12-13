import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";
import { canUseGoogleCalendar } from "@/lib/googleCalendar";
import { googleCalendarUser } from "@/lib/googleCalendarApi";
import { disconnectGoogleCalendar, googleCalendarStatus } from "@/lib/googleCalendarSync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/google-calendar: whether Google Calendar sync is available and its state.
export async function GET() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
  if (!(await canUseGoogleCalendar(clerkUserId))) return NextResponse.json({ ok: true, available: false });
  const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } });
  const connection = user ? await googleCalendarStatus(user.id) : null;
  return NextResponse.json({ ok: true, available: true, connection }, { headers: { "Cache-Control": "no-store" } });
}

// PATCH /api/google-calendar { pushEnabled?, pullEnabled? }
export async function PATCH(request: Request) {
  const user = await googleCalendarUser();
  if ("error" in user) return NextResponse.json({ ok: false, error: user.error }, { status: user.status });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const data: { pushEnabled?: boolean; pullEnabled?: boolean } = {};
  if (typeof body.pushEnabled === "boolean") data.pushEnabled = body.pushEnabled;
  if (typeof body.pullEnabled === "boolean") data.pullEnabled = body.pullEnabled;
  const result = await prisma.googleCalendarSync.updateMany({ where: { userId: user.userId }, data });
  if (!result.count) return NextResponse.json({ ok: false, error: "Google Calendar isn't connected." }, { status: 404 });
  return NextResponse.json({ ok: true, connection: await googleCalendarStatus(user.userId) });
}

// DELETE /api/google-calendar: stop syncing and remove the Google events copied into Mate-E.
export async function DELETE() {
  const user = await googleCalendarUser();
  if ("error" in user) return NextResponse.json({ ok: false, error: user.error }, { status: user.status });
  const result = await disconnectGoogleCalendar(user.userId);
  return NextResponse.json({ ok: true, ...result });
}
