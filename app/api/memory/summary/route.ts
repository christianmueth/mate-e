import { NextResponse } from "next/server";
import { refreshProjectSummary } from "@/lib/projectMemory";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { resolveMemoryProject } from "@/lib/memoryApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIN_INTERVAL_MS = 60_000;

// POST /api/memory/summary — rewrite the project's summary now: { projectId? }
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const project = await resolveMemoryProject(userId, body.projectId);
    if (!project) return NextResponse.json({ ok: false, error: "Project not found." }, { status: 404 });
    if (project.summaryUpdatedAt && Date.now() - project.summaryUpdatedAt.getTime() < MIN_INTERVAL_MS) {
      return NextResponse.json({ ok: true, summary: project.summary, summaryUpdatedAt: project.summaryUpdatedAt.toISOString() });
    }
    const summary = await refreshProjectSummary(userId, project.id, "chat");
    if (!summary) {
      return NextResponse.json({ ok: false, error: "There isn't enough in this project to summarize yet. Add a goal or some tasks first." }, { status: 422 });
    }
    return NextResponse.json({ ok: true, summary, summaryUpdatedAt: new Date().toISOString() });
  } catch (error) {
    console.error("[Memory] summary failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to update the summary right now." }, { status: 500 });
  }
}
