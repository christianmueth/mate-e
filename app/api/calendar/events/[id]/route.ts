import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { parseCalendarEvent } from "@/lib/calendarEventInput";
import { syncGoogleSoon } from "@/lib/googleCalendarSync";
import { conflictResponse } from "@/lib/eventConflicts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getUserId();
    if (!user) return unauthorized();
    const { id } = await context.params;
    const body = await request.json() as Record<string, unknown>;
    const input = parseCalendarEvent(body);
    if (!input.ok) return NextResponse.json({ ok: false, error: input.error }, { status: 400 });
    // Events from any of the user's projects can be edited from the shared calendar; a
    // linked task must belong to the event's own project.
    const existing = await prisma.calendarEvent.findFirst({ where: { id, userId: user, deletedAt: null }, select: { projectId: true, startsAt: true, endsAt: true } });
    if (!existing) return NextResponse.json({ ok: false, error: "Calendar event not found." }, { status: 404 });

    if (input.data.taskId) {
      const task = await prisma.planTask.findFirst({ where: { id: input.data.taskId, userId: user, projectId: existing.projectId, deletedAt: null }, select: { id: true } });
      if (!task) return NextResponse.json({ ok: false, error: "Choose a goal from this event's project." }, { status: 400 });
    }

    // Only a change of time is checked for overlaps, so renaming an event never nags.
    const moved = existing.startsAt.getTime() !== input.data.startsAt.getTime() || existing.endsAt.getTime() !== input.data.endsAt.getTime();
    if (moved && body.allowConflict !== true) {
      const conflict = await conflictResponse(user, input.data.timezone, input.data.startsAt, input.data.endsAt, id);
      if (conflict) return conflict;
    }

    const result = await prisma.calendarEvent.updateMany({
      where: { id, userId: user, deletedAt: null },
      data: { ...input.data, reminderSentAt: null },
    });
    if (!result.count) return NextResponse.json({ ok: false, error: "Calendar event not found." }, { status: 404 });
    syncGoogleSoon(user);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[CalendarEvent] PATCH failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to update the event." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getUserId();
    if (!user) return unauthorized();
    const { id } = await context.params;
    // Soft delete: keeps history so AI-made changes can be undone.
    const result = await prisma.calendarEvent.updateMany({ where: { id, userId: user, deletedAt: null }, data: { deletedAt: new Date() } });
    if (!result.count) return NextResponse.json({ ok: false, error: "Calendar event not found." }, { status: 404 });
    syncGoogleSoon(user);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[CalendarEvent] DELETE failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to delete the event." }, { status: 500 });
  }
}

async function getUserId() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return null;
  const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } });
  return user?.id ?? null;
}

function unauthorized() {
  return NextResponse.json({ ok: false, error: "Sign in to manage your calendar." }, { status: 401 });
}
