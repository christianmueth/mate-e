import { NextResponse } from "next/server";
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
    const { task, next } = await updateTask(userId, id, body);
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
