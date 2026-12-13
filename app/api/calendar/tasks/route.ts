import { NextResponse } from "next/server";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { getRouteUserId } from "@/lib/routeUser";
import { createTask, TaskError } from "@/lib/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Kept for the calendar screen; creates the task in the active project via the task service.
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return NextResponse.json({ ok: false, error: "Sign in to create a plan task." }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const project = await getActiveWorkspaceProject(userId);
    const task = await createTask(userId, project.id, { title: body.title, description: body.description, dueAt: body.dueAt || null }, "user");
    return NextResponse.json({ ok: true, task }, { status: 201 });
  } catch (error) {
    if (error instanceof TaskError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[CalendarTasks] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to create the task." }, { status: 500 });
  }
}
