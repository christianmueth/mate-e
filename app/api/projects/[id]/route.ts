import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getActiveWorkspaceProject, setActiveProject } from "@/lib/activeWorkspaceProject";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUSES = ["ACTIVE", "PAUSED", "DONE", "ARCHIVED"];

// PATCH /api/projects/:id — { title?, goal?, targetDate?, status?, active?: true }
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const project = await prisma.workspaceProject.findFirst({ where: { id, userId, deletedAt: null }, select: { id: true } });
    if (!project) return NextResponse.json({ ok: false, error: "Project not found." }, { status: 404 });

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const data: { title?: string; goal?: string | null; targetDate?: Date | null; status?: string } = {};
    if (body.title !== undefined) {
      const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : "";
      if (!title) return NextResponse.json({ ok: false, error: "A project name is required." }, { status: 400 });
      data.title = title;
    }
    if (body.goal !== undefined) data.goal = typeof body.goal === "string" ? body.goal.trim().slice(0, 1000) || null : null;
    if (body.targetDate !== undefined) {
      if (body.targetDate === null || body.targetDate === "") data.targetDate = null;
      else {
        const date = new Date(String(body.targetDate));
        if (Number.isNaN(date.getTime())) return NextResponse.json({ ok: false, error: "Target date is not a valid date." }, { status: 400 });
        data.targetDate = date;
      }
    }
    if (body.status !== undefined) {
      const status = String(body.status).toUpperCase();
      if (!STATUSES.includes(status)) return NextResponse.json({ ok: false, error: "Unknown project status." }, { status: 400 });
      data.status = status;
    }

    const updated = Object.keys(data).length
      ? await prisma.workspaceProject.update({ where: { id }, data, select: { id: true, title: true, goal: true, targetDate: true, status: true } })
      : await prisma.workspaceProject.findUniqueOrThrow({ where: { id }, select: { id: true, title: true, goal: true, targetDate: true, status: true } });
    if (body.active === true) await setActiveProject(userId, id);
    return NextResponse.json({ ok: true, project: updated });
  } catch (error) {
    console.error("[Project] PATCH failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to update the project." }, { status: 500 });
  }
}

// DELETE /api/projects/:id — soft delete. If it was active, another project becomes active.
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const result = await prisma.workspaceProject.updateMany({ where: { id, userId, deletedAt: null }, data: { deletedAt: new Date() } });
    if (!result.count) return NextResponse.json({ ok: false, error: "Project not found." }, { status: 404 });
    await prisma.user.updateMany({ where: { id: userId, activeProjectId: id }, data: { activeProjectId: null } });
    const active = await getActiveWorkspaceProject(userId);
    return NextResponse.json({ ok: true, activeProject: active });
  } catch (error) {
    console.error("[Project] DELETE failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to delete the project." }, { status: 500 });
  }
}
