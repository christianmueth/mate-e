import { NextResponse } from "next/server";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { listProjectGoals } from "@/lib/projectGoals";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/goals — the active project's goals with session progress, and the sessions
// that ended without being checked off ("Did you do this?"). Goals are created, edited
// and completed through /api/tasks; sessions are calendar events with taskId set.
export async function GET() {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const project = await getActiveWorkspaceProject(userId);
    const { goals, checkIns } = await listProjectGoals(userId, project.id);
    return NextResponse.json({ ok: true, project: { id: project.id, title: project.title }, goals, checkIns });
  } catch (error) {
    console.error("[Goals] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load your goals." }, { status: 500 });
  }
}
