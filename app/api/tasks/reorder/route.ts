import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { reorderTasks } from "@/lib/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/tasks/reorder — { projectId, taskIds: [...] } in their new order (drag to reorder).
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as { projectId?: unknown; taskIds?: unknown };
    const projectId = typeof body.projectId === "string" ? body.projectId : "";
    const taskIds = Array.isArray(body.taskIds) ? body.taskIds.filter((id): id is string => typeof id === "string").slice(0, 500) : [];
    const project = await prisma.workspaceProject.findFirst({ where: { id: projectId, userId, deletedAt: null }, select: { id: true } });
    if (!project) return NextResponse.json({ ok: false, error: "Project not found." }, { status: 404 });
    const updated = await reorderTasks(userId, project.id, taskIds);
    return NextResponse.json({ ok: true, updated });
  } catch (error) {
    console.error("[TasksReorder] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to reorder tasks." }, { status: 500 });
  }
}
