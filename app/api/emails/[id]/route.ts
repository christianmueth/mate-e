import { NextResponse } from "next/server";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { cancelEmail, OutboxError, retryEmail } from "@/lib/outbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// PATCH /api/emails/:id — { action: "cancel" } a scheduled message, or { action: "retry" } one that failed.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const userId = await getRouteUserId();
  if (!userId) return unauthorizedResponse();
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { action?: unknown };
  try {
    if (body.action === "cancel") {
      await cancelEmail(userId, id);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "retry") {
      const result = await retryEmail(userId, id);
      return NextResponse.json({ ok: true, followUp: result.followUp });
    }
    return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (error) {
    if (error instanceof OutboxError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Emails] PATCH failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "Unable to update that message." }, { status: 500 });
  }
}
