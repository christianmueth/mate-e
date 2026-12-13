import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { getCapture } from "@/lib/captures";
import { reviseCapture, type AssistantTurn } from "@/lib/captureAssistant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// POST /api/captures/:id/assistant — { instruction, history? } proposes an edit to a capture.
// Nothing is saved: the page shows the proposal and applies it with PATCH.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const instruction = typeof body.instruction === "string" ? body.instruction : "";
    const history = Array.isArray(body.history) ? (body.history as AssistantTurn[]) : [];

    const { id } = await params;
    const capture = await getCapture(user.id, id);
    if (!capture) return NextResponse.json({ ok: false, error: "Capture not found." }, { status: 404 });

    const revision = await reviseCapture({
      title: capture.title,
      notes: capture.notes,
      instruction,
      history,
      userId: user.id,
      projectId: capture.projectId,
    });
    if (!revision.ok) return NextResponse.json({ ok: false, error: revision.error }, { status: revision.status });
    return NextResponse.json(revision);
  } catch (error) {
    console.error("[Captures] assistant failed:", error);
    return NextResponse.json({ ok: false, error: "Mate-E couldn't edit this right now." }, { status: 500 });
  }
}
