import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { deleteCapture, getCapture, MAX_CAPTURE_NOTES, updateCapture } from "@/lib/captures";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/captures/:id — one of the user's captures with its full text.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const { id } = await params;
    const capture = await getCapture(user.id, id);
    if (!capture) return NextResponse.json({ ok: false, error: "Capture not found." }, { status: 404 });
    return NextResponse.json({ ok: true, id: capture.id, title: capture.title, notes: capture.notes });
  } catch (error) {
    console.error("[Captures] read failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load that capture." }, { status: 500 });
  }
}

// DELETE /api/captures/:id — remove one of the user's captures.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const { id } = await params;
    const deleted = await deleteCapture(user.id, id);
    if (!deleted) return NextResponse.json({ ok: false, error: "Capture not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[Captures] delete failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to delete that capture." }, { status: 500 });
  }
}

// PATCH /api/captures/:id — { title?, notes? } edits a saved capture's title and text.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const title = typeof body.title === "string" ? body.title : undefined;
    const notes = typeof body.notes === "string" ? body.notes : undefined;
    if (title === undefined && notes === undefined) return NextResponse.json({ ok: false, error: "Nothing to save." }, { status: 400 });
    if (notes !== undefined && notes.length > MAX_CAPTURE_NOTES) return NextResponse.json({ ok: false, error: "That capture is too long to save." }, { status: 413 });
    const { id } = await params;
    const saved = await updateCapture(user.id, id, { title, notes });
    if (!saved) return NextResponse.json({ ok: false, error: "Capture not found." }, { status: 404 });
    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    console.error("[Captures] update failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to save that capture." }, { status: 500 });
  }
}
