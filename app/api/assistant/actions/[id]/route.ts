import { NextResponse } from "next/server";
import { ActionError, approveAction, rejectAction, undoAction } from "@/lib/assistant/actions";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { syncGoogleSoon } from "@/lib/googleCalendarSync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/assistant/actions/:id — { op: "approve" | "reject" | "undo" }
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as { op?: unknown };
    const op = body.op;
    const action = op === "approve"
      ? await approveAction(userId, id)
      : op === "reject"
        ? await rejectAction(userId, id)
        : op === "undo"
          ? await undoAction(userId, id)
          : null;
    if (!action) return NextResponse.json({ ok: false, error: "op must be approve, reject or undo." }, { status: 400 });
    // Approving or undoing can add, move or remove calendar events.
    if (op !== "reject") syncGoogleSoon(userId);
    return NextResponse.json({ ok: true, action });
  } catch (error) {
    if (error instanceof ActionError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[AssistantAction] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to change that action." }, { status: 500 });
  }
}
