import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { track } from "@/lib/analytics";
import { safeTimeZone } from "@/lib/assistant/time";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { ALL_DAYS, formatSchedule, parseDays, parseTimeOfDay } from "@/lib/schedule";
import { createCustomInstruction, instructionForClient, InstructionError } from "@/lib/scheduledRuns";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/instructions — { instruction, title?, time: "16:00", days: [5], timeZone, emailEnabled?, scope?: "project" | "all" }
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const time = parseTimeOfDay(body.time);
    const days = parseDays(body.days) ?? (body.days === undefined ? ALL_DAYS : null);
    if (!time || !days) return NextResponse.json({ ok: false, error: "Pick a time and at least one day." }, { status: 400 });
    const projectId = body.scope === "all" ? null : (await getActiveWorkspaceProject(userId)).id;
    const created = await createCustomInstruction({
      userId,
      projectId,
      instruction: typeof body.instruction === "string" ? body.instruction : "",
      title: typeof body.title === "string" ? body.title : null,
      schedule: formatSchedule({ ...time, days }),
      timeZone: safeTimeZone(body.timeZone),
      emailEnabled: body.emailEnabled !== false,
    });
    void track(userId, "scheduled_instruction_created", { projectId, properties: { via: "form", days: days.length } }).catch(() => undefined);
    return NextResponse.json({ ok: true, instruction: instructionForClient(created) }, { status: 201 });
  } catch (error) {
    if (error instanceof InstructionError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Instructions] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to save that instruction." }, { status: 500 });
  }
}

// GET /api/instructions — the user's scheduled instructions, briefing first.
export async function GET() {
  const userId = await getRouteUserId();
  if (!userId) return unauthorizedResponse();
  const items = await prisma.scheduledInstruction.findMany({ where: { userId, deletedAt: null }, orderBy: [{ kind: "asc" }, { createdAt: "asc" }] });
  return NextResponse.json({ ok: true, instructions: items.map(instructionForClient) });
}
