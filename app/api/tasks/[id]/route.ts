import { NextResponse } from "next/server";
import { extractMemoriesInBackground } from "@/lib/projectMemory";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { deleteTask, TaskError, updateTask } from "@/lib/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PATCH /api/tasks/:id — update fields; status "DONE" completes it (and rolls a recurring task forward).
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const { task, next, before } = await updateTask(userId, id, body);
    if (before.status !== "DONE" && task.status === "DONE" && !task.recurrenceRule) {
      // A finished task can settle a decision or reveal a fact worth remembering.
      extractMemoriesInBackground({
        userId,
        projectId: task.projectId,
        sourceRef: `task:${task.id}`,
        text: `The user marked a task done: "${task.title}".${task.description ? `\nTask notes: ${task.description.slice(0, 1500)}` : ""}`,
      });
    }
    return NextResponse.json({ ok: true, task, nextInstance: next });
  } catch (error) {
    return errorResponse(error, "Unable to update the task.");
  }
}

// DELETE /api/tasks/:id — soft delete the task and its subtasks.
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const { deletedIds } = await deleteTask(userId, id);
    return NextResponse.json({ ok: true, deletedIds });
  } catch (error) {
    return errorResponse(error, "Unable to delete the task.");
  }
}

function errorResponse(error: unknown, fallback: string) {
  if (error instanceof TaskError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  console.error("[Task]", fallback, error);
  return NextResponse.json({ ok: false, error: fallback }, { status: 500 });
}
