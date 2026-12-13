import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { safeTimeZone } from "@/lib/assistant/time";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { formatSchedule, nextRunAt, parseDays, parseSchedule, parseTimeOfDay } from "@/lib/schedule";
import { instructionForClient } from "@/lib/scheduledRuns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PATCH /api/instructions/:id — { enabled?, emailEnabled?, time?, days?, instruction?, title?, timeZone? }
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const existing = await prisma.scheduledInstruction.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const current = parseSchedule(existing.schedule) ?? { hour: 7, minute: 30, days: [0, 1, 2, 3, 4, 5, 6] };
    const time = body.time === undefined ? { hour: current.hour, minute: current.minute } : parseTimeOfDay(body.time);
    const days = body.days === undefined ? current.days : parseDays(body.days);
    if (!time || !days) return NextResponse.json({ ok: false, error: "Pick a time and at least one day." }, { status: 400 });
    if (existing.kind === "briefing" && (time.hour < 5 || time.hour >= 12)) {
      return NextResponse.json({ ok: false, error: "Morning briefings go out between 5:00 AM and noon." }, { status: 400 });
    }
    const schedule = formatSchedule({ ...time, days });
    const timeZone = body.timeZone === undefined ? existing.timeZone : safeTimeZone(body.timeZone);
    const enabled = typeof body.enabled === "boolean" ? body.enabled : existing.enabled;

    const data: Record<string, unknown> = { schedule, timeZone, enabled };
    if (typeof body.emailEnabled === "boolean") data.emailEnabled = body.emailEnabled;
    if (existing.kind !== "briefing") {
      if (typeof body.instruction === "string") {
        const instruction = body.instruction.replace(/\s+/g, " ").trim().slice(0, 1000);
        if (instruction.length < 4) return NextResponse.json({ ok: false, error: "Say what Mate-E should do." }, { status: 400 });
        data.instruction = instruction;
      }
      if (typeof body.title === "string" && body.title.trim()) data.title = body.title.trim().slice(0, 80);
    }
    if (enabled && (schedule !== existing.schedule || timeZone !== existing.timeZone || !existing.enabled || !existing.nextRunAt)) {
      data.nextRunAt = nextRunAt(schedule, timeZone, new Date());
    }
    const updated = await prisma.scheduledInstruction.update({ where: { id }, data });
    return NextResponse.json({ ok: true, instruction: instructionForClient(updated) });
  } catch (error) {
    console.error("[Instructions] PATCH failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to update that." }, { status: 500 });
  }
}

// DELETE /api/instructions/:id — remove a custom instruction (the briefing can only be turned off).
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await getRouteUserId();
  if (!userId) return unauthorizedResponse();
  const { id } = await context.params;
  const result = await prisma.scheduledInstruction.updateMany({
    where: { id, userId, deletedAt: null, kind: { not: "briefing" } },
    data: { deletedAt: new Date(), enabled: false },
  });
  if (!result.count) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
