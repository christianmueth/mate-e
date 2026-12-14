import { NextResponse } from "next/server";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { FollowUpError } from "@/lib/followUps";
import { dismissSuggestion, SuggestionError, trackSuggestion } from "@/lib/gmailDiscovery";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PATCH /api/follow-up-suggestions/:id — { action: "track" } (a goal + follow-up in the current project),
// { action: "dismiss" }, or { action: "mute" } (never suggest this person again).
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await getRouteUserId();
  if (!userId) return unauthorizedResponse();
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { action?: unknown };
  try {
    if (body.action === "track") {
      const project = await getActiveWorkspaceProject(userId);
      return NextResponse.json({ ok: true, ...(await trackSuggestion(userId, id, project.id)) });
    }
    if (body.action === "dismiss" || body.action === "mute") {
      await dismissSuggestion(userId, id, body.action === "mute");
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (error) {
    if (error instanceof SuggestionError || error instanceof FollowUpError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Suggestions] PATCH failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "Unable to update that suggestion." }, { status: 500 });
  }
}
