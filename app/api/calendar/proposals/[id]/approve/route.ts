import { auth } from "@clerk/nextjs/server";
import { NextResponse, after } from "next/server";
import { track } from "@/lib/analytics";
import { prisma } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { safeTimeZone } from "@/lib/assistant/time";
import { syncGoogleSoon } from "@/lib/googleCalendarSync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ProposedBlock = { title: string; startsAt: string; endsAt: string };

const MAX_BLOCKS = 40;

// POST — approve a proposal. The body may carry the blocks as the user edited them
// ({ items, timeZone }); otherwise the suggested blocks are used as they are.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to approve calendar changes." }, { status: 401 });
    const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } });
    if (!user) return NextResponse.json({ ok: false, error: "Calendar planner storage is unavailable." }, { status: 503 });
    const project = await getActiveWorkspaceProject(user.id);
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as { items?: unknown; timeZone?: unknown };
    const edited = body.items === undefined ? null : sanitizeBlocks(body.items);
    if (edited && (!edited.length || edited.length > MAX_BLOCKS)) {
      return NextResponse.json({ ok: false, error: `Keep between 1 and ${MAX_BLOCKS} time blocks.` }, { status: 400 });
    }
    const timeZone = safeTimeZone(body.timeZone);

    const created = await prisma.$transaction(async (transaction) => {
      const proposal = await transaction.calendarProposal.findFirst({ where: { id, userId: user.id, projectId: project.id }, select: { id: true, title: true, projectId: true, taskId: true, status: true, items: true } });
      if (!proposal) return { kind: "missing" as const };
      if (proposal.status === "APPROVED") return { kind: "approved" as const };
      const blocks = edited ?? sanitizeBlocks(proposal.items);
      if (!blocks.length) return { kind: "invalid" as const };
      const claimed = await transaction.calendarProposal.updateMany({
        where: { id: proposal.id, status: "PENDING" },
        data: { status: "APPROVED", appliedAt: new Date() },
      });
      if (!claimed.count) return { kind: "approved" as const };
      await transaction.calendarEvent.createMany({
        data: blocks.map((block) => ({
          userId: user.id,
          projectId: proposal.projectId,
          proposalId: proposal.id,
          taskId: proposal.taskId,
          title: block.title,
          startsAt: new Date(block.startsAt),
          endsAt: new Date(block.endsAt),
          timezone: timeZone,
        })),
      });
      return { kind: "created" as const, count: blocks.length };
    });

    if (created.kind === "missing") return NextResponse.json({ ok: false, error: "Scheduling proposal not found." }, { status: 404 });
    if (created.kind === "invalid") return NextResponse.json({ ok: false, error: "Scheduling proposal is invalid." }, { status: 400 });
    if (created.kind === "created") {
      after(() => track(user.id, "scheduling_proposal_accepted", { projectId: project.id, properties: { proposalId: id, events: created.count } }));
    }
    syncGoogleSoon(user.id);
    return NextResponse.json({ ok: true, created: created.kind === "created" ? created.count : 0, alreadyApproved: created.kind === "approved" });
  } catch (error) {
    console.error("[CalendarProposalApprove] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to approve calendar changes." }, { status: 500 });
  }
}

function sanitizeBlocks(value: unknown): ProposedBlock[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is ProposedBlock => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const record = item as Record<string, unknown>;
    if (typeof record.title !== "string" || !record.title.trim() || typeof record.startsAt !== "string" || typeof record.endsAt !== "string") return false;
    const start = new Date(record.startsAt).getTime();
    const end = new Date(record.endsAt).getTime();
    // End after start, and no single block longer than 12 hours.
    return !Number.isNaN(start) && !Number.isNaN(end) && end > start && end - start <= 12 * 3_600_000;
  }).map((item) => ({ title: item.title.trim().slice(0, 160), startsAt: item.startsAt, endsAt: item.endsAt }));
}
