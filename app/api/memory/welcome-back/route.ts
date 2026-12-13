import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { track } from "@/lib/analytics";
import { buildWelcomeBack, WELCOME_BACK_AFTER_DAYS } from "@/lib/projectMemory";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { resolveMemoryProject } from "@/lib/memoryApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/memory/welcome-back — three-line recap for a project untouched since `since`:
// { projectId?, since: ISO date }. The Do page asks for it when the gap is a week or more.
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const since = typeof body.since === "string" ? new Date(body.since) : null;
    if (!since || Number.isNaN(since.getTime()) || Date.now() - since.getTime() < WELCOME_BACK_AFTER_DAYS * 86_400_000 - 60_000) {
      return NextResponse.json({ ok: false, error: "No recap needed." }, { status: 400 });
    }
    const project = await resolveMemoryProject(userId, body.projectId);
    if (!project) return NextResponse.json({ ok: false, error: "Project not found." }, { status: 404 });

    // One recap per project per hour is plenty; this also keeps reloads from re-billing.
    const recent = await prisma.aiRun.count({
      where: { userId, projectId: project.id, feature: "welcome_back", ok: true, createdAt: { gte: new Date(Date.now() - 3_600_000) } },
    });
    if (recent >= 2) return NextResponse.json({ ok: false, error: "Recap already shown." }, { status: 429 });

    const lines = await buildWelcomeBack(userId, project.id, since);
    if (!lines) return NextResponse.json({ ok: false, error: "Nothing to recap yet." }, { status: 422 });
    void track(userId, "welcome_back_shown", { projectId: project.id, properties: { idleDays: Math.floor((Date.now() - since.getTime()) / 86_400_000) } }).catch(() => undefined);
    return NextResponse.json({ ok: true, lines, projectTitle: project.title });
  } catch (error) {
    console.error("[Memory] welcome-back failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to build the recap right now." }, { status: 500 });
  }
}
