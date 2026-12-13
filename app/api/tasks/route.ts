import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { createTask, listTasks, TaskError } from "@/lib/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/tasks?projectId=...&includeDone=1 — tasks in a project (default: the active one).
export async function GET(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const url = new URL(request.url);
    const projectId = await resolveProjectId(userId, url.searchParams.get("projectId"));
    if (!projectId) return NextResponse.json({ ok: false, error: "Project not found." }, { status: 404 });
    const tasks = await listTasks(userId, projectId, { includeDone: url.searchParams.get("includeDone") === "1" });
    return NextResponse.json({ ok: true, projectId, tasks });
  } catch (error) {
    console.error("[Tasks] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load tasks." }, { status: 500 });
  }
}

// POST /api/tasks — create a task: { title, description?, priority?, dueAt?, estimateMinutes?, recurrenceRule?, parentId?, dependsOnId?, projectId? }
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const projectId = await resolveProjectId(userId, typeof body.projectId === "string" ? body.projectId : null);
    if (!projectId) return NextResponse.json({ ok: false, error: "Project not found." }, { status: 404 });
    const task = await createTask(userId, projectId, body, "user");
    return NextResponse.json({ ok: true, task }, { status: 201 });
  } catch (error) {
    if (error instanceof TaskError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Tasks] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to create the task." }, { status: 500 });
  }
}

async function resolveProjectId(userId: string, requested: string | null) {
  if (!requested) return (await getActiveWorkspaceProject(userId)).id;
  const project = await prisma.workspaceProject.findFirst({ where: { id: requested, userId, deletedAt: null }, select: { id: true } });
  return project?.id ?? null;
}
