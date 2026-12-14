import { NextResponse } from "next/server";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { listProjectGoals } from "@/lib/projectGoals";
import { draftsForGoals } from "@/lib/drafts";
import { captureHref } from "@/lib/routes";
import { webResearchAvailable } from "@/lib/webResearch";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";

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
    const drafts = await draftsForGoals(userId, goals.map((goal) => goal.id));
    const withDrafts = goals.map((goal) => ({
      ...goal,
      drafts: (drafts.get(goal.id) ?? []).map((draft) => ({ id: draft.id, title: draft.title, href: captureHref(draft.id, draft.slug) })),
    }));
    return NextResponse.json({ ok: true, project: { id: project.id, title: project.title }, goals: withDrafts, checkIns, research: webResearchAvailable() });
  } catch (error) {
    console.error("[Goals] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load your goals." }, { status: 500 });
  }
}
