import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { track } from "@/lib/analytics";
import { cleanMemoryContent, isMemoryKind } from "@/lib/projectMemory";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { memorySelect, resolveMemoryProject, toMemoryItem } from "@/lib/memoryApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/memory?projectId=... — what Mate-E remembers for a project (default: the active one),
// plus what it remembers about the user, and the project's rolling summary.
export async function GET(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const project = await resolveMemoryProject(userId, new URL(request.url).searchParams.get("projectId"));
    if (!project) return NextResponse.json({ ok: false, error: "Project not found." }, { status: 404 });
    const items = await prisma.projectMemory.findMany({
      where: { userId, deletedAt: null, OR: [{ projectId: project.id }, { projectId: null }] },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: memorySelect,
    });
    return NextResponse.json({
      ok: true,
      project: { id: project.id, title: project.title, summary: project.summary, summaryUpdatedAt: project.summaryUpdatedAt?.toISOString() ?? null },
      items: items.map(toMemoryItem),
    });
  } catch (error) {
    console.error("[Memory] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load memory." }, { status: 500 });
  }
}

// POST /api/memory — add an item: { kind, content, aboutUser?, projectId? }
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const content = cleanMemoryContent(body.content);
    if (!content) return NextResponse.json({ ok: false, error: "Write what Mate-E should remember." }, { status: 400 });
    const kind = isMemoryKind(body.kind) ? body.kind : "fact";
    const project = await resolveMemoryProject(userId, body.projectId);
    if (!project) return NextResponse.json({ ok: false, error: "Project not found." }, { status: 404 });
    const item = await prisma.projectMemory.create({
      data: { userId, projectId: body.aboutUser === true ? null : project.id, kind, content, sourceRef: "user:panel" },
      select: memorySelect,
    });
    void track(userId, "memory_edited", { projectId: project.id, properties: { action: "added", kind } }).catch(() => undefined);
    return NextResponse.json({ ok: true, item: toMemoryItem(item) }, { status: 201 });
  } catch (error) {
    console.error("[Memory] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to save that." }, { status: 500 });
  }
}
