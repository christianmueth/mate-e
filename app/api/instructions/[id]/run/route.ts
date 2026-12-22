import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { runForClient, runInstruction } from "@/lib/scheduledRuns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_MANUAL_RUNS_PER_DAY = 5;

// POST /api/instructions/:id/run — run it now and show the result in the app (no email).
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const instruction = await prisma.scheduledInstruction.findFirst({
      where: { id, userId, deletedAt: null },
      include: { user: { select: { clerkUserId: true } } },
    });
    if (!instruction) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
    const recent = await prisma.scheduledRun.count({ where: { instructionId: id, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
    if (recent >= MAX_MANUAL_RUNS_PER_DAY) {
      return NextResponse.json({ ok: false, error: "That ran several times today already. Try again tomorrow." }, { status: 429 });
    }
    const outcome = await runInstruction(instruction, new Date(), { email: false });
    if (outcome.status === "SKIPPED") {
      const message = instruction.kind === "weekly_review"
        ? "There are no active goals to review yet."
        : instruction.kind === "autopilot"
          ? "Every goal is moving. Nothing needs fixing right now."
          : "Nothing is due today, so there's no briefing to show.";
      return NextResponse.json({ ok: true, skipped: true, message });
    }
    const run = outcome.runId ? await prisma.scheduledRun.findUnique({ where: { id: outcome.runId } }) : null;
    return NextResponse.json({ ok: outcome.status === "READY", run: run ? runForClient(run) : null, error: outcome.status === "FAILED" ? "Mate-E couldn't finish that run." : undefined });
  } catch (error) {
    console.error("[Instructions] run failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to run that right now." }, { status: 500 });
  }
}
