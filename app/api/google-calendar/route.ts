import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";
import { googleCalendarAccess } from "@/lib/googleCalendar";
import { GMAIL_SCOPES } from "@/lib/googleScopes";
import { googleCalendarUser } from "@/lib/googleCalendarApi";
import { disconnectGoogleCalendar, googleCalendarStatus } from "@/lib/googleCalendarSync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/google-calendar: whether Google Calendar sync is available and its state.
export async function GET() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
  const access = await googleCalendarAccess(clerkUserId);
  if (access === "unavailable") return NextResponse.json({ ok: true, available: false });
  const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } });
  const [connection, gmail] = user
    ? await Promise.all([googleCalendarStatus(user.id), prisma.gmailConnection.findUnique({ where: { userId: user.id }, select: { id: true } })])
    : [null, null];
  // Scopes of other Google features, asked for again so connecting the calendar keeps them.
  const keepScopes = gmail ? GMAIL_SCOPES : [];
  // "upgrade": the plan doesn't include sync; the panel offers Premium (and disconnecting).
  return NextResponse.json({ ok: true, available: access === "allowed", upgrade: access === "upgrade", connection, keepScopes }, { headers: { "Cache-Control": "no-store" } });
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
// Always allowed, whatever the plan, so nobody is stuck with a sync they can't stop.
export async function DELETE() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
  const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } });
  if (!user) return NextResponse.json({ ok: false, error: "Account not found." }, { status: 404 });
  const result = await disconnectGoogleCalendar(user.id);
  return NextResponse.json({ ok: true, ...result });
}
