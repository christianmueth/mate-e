import { NextResponse } from "next/server";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { listProjectGoals } from "@/lib/projectGoals";
import { draftsForGoals } from "@/lib/drafts";
import { webResearchAvailable } from "@/lib/webResearch";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { prisma } from "@/lib/db";
import { readBrief } from "@/lib/goalBrief";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/goals — the active project's goals with event progress, and the events
// that ended without being checked off ("Did you do this?"). Goals are created, edited
// and completed through /api/tasks; events are calendar events with taskId set.
export async function GET() {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const project = await getActiveWorkspaceProject(userId);
    const { goals, checkIns } = await listProjectGoals(userId, project.id);
    // Documents drafted for each goal ("Draft this"), newest first.
    const ids = goals.map((goal) => goal.id);
    const [drafts, briefs, files] = await Promise.all([
      draftsForGoals(userId, ids),
      // Each goal's running summary (what it needs next), and how many files it has.
      prisma.planTask.findMany({ where: { id: { in: ids }, userId }, select: { id: true, brief: true } }),
      prisma.contextFile.groupBy({ by: ["goalId"], where: { userId, goalId: { in: ids }, deletedAt: null }, _count: { _all: true } }),
    ]);
    const briefOf = new Map(briefs.map((row) => [row.id, readBrief(row.brief)]));
    const filesOf = new Map(files.map((row) => [row.goalId, row._count._all]));
    const withDrafts = goals.map((goal) => {
      const brief = briefOf.get(goal.id);
      return {
        ...goal,
        drafts: drafts.get(goal.id) ?? [],
        brief: brief ? { summary: brief.summary, latest: brief.latest, needed: brief.needed.map(({ what, kind, why }) => ({ what, kind, why })) } : null,
        files: filesOf.get(goal.id) ?? 0,
      };
    });
    return NextResponse.json({ ok: true, project: { id: project.id, title: project.title }, goals: withDrafts, checkIns, research: webResearchAvailable() });
  } catch (error) {
    console.error("[Goals] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load your goals." }, { status: 500 });
  }
}
