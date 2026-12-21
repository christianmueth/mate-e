import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import type { AssistantTurn } from "@/lib/captureAssistant";
import { getPresentation, revisePresentation } from "@/lib/presentations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// POST /api/presentations/:id/assistant — { instruction, history? } proposes an edit.
// Nothing is saved: the page shows the proposal and applies it with PATCH.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const { id } = await params;
    const item = await getPresentation(user.id, id);
    if (!item) return NextResponse.json({ ok: false, error: "Presentation not found." }, { status: 404 });
    const revision = await revisePresentation({
      title: item.title,
      presentation: item.presentation,
      instruction: typeof body.instruction === "string" ? body.instruction : "",
      history: Array.isArray(body.history) ? (body.history as AssistantTurn[]) : [],
      userId: user.id,
      projectId: item.projectId,
    });
    if (!revision.ok) return NextResponse.json({ ok: false, error: revision.error }, { status: revision.status });
    return NextResponse.json(revision);
  } catch (error) {
    console.error("[Presentations] assistant failed:", error);
    return NextResponse.json({ ok: false, error: "Mate-E couldn't edit this right now." }, { status: 500 });
  }
}
