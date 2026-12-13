import { auth } from "@clerk/nextjs/server";
import { NextResponse, after } from "next/server";
import { track } from "@/lib/analytics";
import { buildConflictFreeProposal, DEFAULT_AVAILABILITY, sanitizeAvailability, sanitizePreferences, type SchedulingPreferences } from "@/lib/calendarPlanner";
import { parseSchedulingInstruction } from "@/lib/schedulingInstruction";
import { prisma, safeUpsertUser } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { safeTimeZone } from "@/lib/assistant/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return unauthorized();
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Calendar planner storage is unavailable." }, { status: 503 });
    const project = await getActiveWorkspaceProject(user.id);
    const body = await request.json() as Record<string, unknown>;
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : "";
    const deadline = typeof body.deadline === "string" ? new Date(body.deadline) : null;
    const hours = Number(body.hours);
    const timeZone = safeTimeZone(body.timeZone);
    const taskId = typeof body.taskId === "string" && body.taskId ? body.taskId : null;
    if (!title || !deadline || Number.isNaN(deadline.getTime()) || deadline <= new Date() || !Number.isInteger(hours * 2) || hours < 0.5 || hours > 80) {
      return NextResponse.json({ ok: false, error: "Provide a title, a future deadline, and 0.5–80 hours." }, { status: 400 });
    }
    if (taskId && !await prisma.planTask.findFirst({ where: { id: taskId, userId: user.id, projectId: project.id, deletedAt: null }, select: { id: true } })) {
      return NextResponse.json({ ok: false, error: "Choose a task from your active workspace project." }, { status: 400 });
    }

    const [availabilityRecord, events] = await Promise.all([
      prisma.calendarAvailability.findUnique({ where: { userId: user.id } }),
      prisma.calendarEvent.findMany({
        where: { userId: user.id, startsAt: { lte: deadline }, deletedAt: null, allDay: false },
        select: { startsAt: true, endsAt: true, recurrence: true, recurrenceUntil: true },
      }),
    ]);
    const availability = availabilityRecord ? sanitizeAvailability(availabilityRecord) : DEFAULT_AVAILABILITY;

    // Re-suggesting: steer away from the slots of the suggestion being replaced, and apply
    // what the user asked for ("mornings only", "not Friday", "2 hour sessions").
    const previousId = typeof body.previousProposalId === "string" ? body.previousProposalId : null;
    const previous = previousId
      ? await prisma.calendarProposal.findFirst({ where: { id: previousId, userId: user.id, status: "PENDING" }, select: { id: true, items: true } })
      : null;
    const avoid = previous ? blocksOf(previous.items).map((item) => ({ start: new Date(item.startsAt), end: new Date(item.endsAt) })) : [];
    let preferences: SchedulingPreferences = sanitizePreferences(body.preferences);
    const instruction = typeof body.instruction === "string" ? body.instruction.trim().slice(0, 400) : "";
    if (instruction) {
      try {
        preferences = { ...preferences, ...dropEmpty(await parseSchedulingInstruction({ instruction, timeZone, userId: user.id, projectId: project.id })) };
      } catch (error) {
        return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Couldn't read that request." }, { status: 503 });
      }
    }

    const plan = (avoidSlots: typeof avoid) => buildConflictFreeProposal({ title, deadline, totalMinutes: Math.round(hours * 60), availability, events, timeZone, preferences, avoid: avoidSlots });
    let result = plan(avoid);
    // If avoiding the old slots leaves no room, fall back to allowing them (preferences still apply).
    if ("error" in result && avoid.length) result = plan([]);
    if ("error" in result) return NextResponse.json({ ok: false, error: result.error }, { status: 409 });
    if (previous) await prisma.calendarProposal.updateMany({ where: { id: previous.id, status: "PENDING" }, data: { status: "REPLACED" } });

    const proposal = await prisma.calendarProposal.create({
      data: { userId: user.id, projectId: project.id, taskId, title, deadline, totalMinutes: Math.round(hours * 60), items: result.blocks },
      select: { id: true, title: true, deadline: true, totalMinutes: true, items: true, status: true, taskId: true },
    });
    after(() => track(user.id, "scheduling_proposal_created", {
      projectId: project.id,
      properties: { proposalId: proposal.id, blocks: result.blocks.length, totalMinutes: Math.round(hours * 60) },
    }));
    return NextResponse.json({ ok: true, proposal, preferences });
  } catch (error) {
    console.error("[CalendarProposals] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to create a scheduling proposal." }, { status: 500 });
  }
}

function unauthorized() {
  return NextResponse.json({ ok: false, error: "Sign in to use the calendar planner." }, { status: 401 });
}

function blocksOf(value: unknown) {
  if (!Array.isArray(value)) return [] as Array<{ startsAt: string; endsAt: string }>;
  return value.filter((item): item is { startsAt: string; endsAt: string } =>
    Boolean(item) && typeof item === "object" && typeof (item as Record<string, unknown>).startsAt === "string" && typeof (item as Record<string, unknown>).endsAt === "string");
}

function dropEmpty(preferences: SchedulingPreferences): SchedulingPreferences {
  return Object.fromEntries(Object.entries(preferences).filter(([, value]) => value !== null && value !== "any" && !(Array.isArray(value) && !value.length))) as SchedulingPreferences;
}
