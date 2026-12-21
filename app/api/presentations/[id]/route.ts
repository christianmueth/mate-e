import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { parsePresentation } from "@/lib/presentationContent";
import { deletePresentation, getPresentation, updatePresentation } from "@/lib/presentations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/presentations/:id — one of the user's presentations; "notes" holds the slides as JSON.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const { id } = await params;
    const item = await getPresentation(user.id, id);
    if (!item) return NextResponse.json({ ok: false, error: "Presentation not found." }, { status: 404 });
    return NextResponse.json({ ok: true, id: item.id, title: item.title, notes: JSON.stringify(item.presentation) });
  } catch (error) {
    console.error("[Presentations] read failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load that presentation." }, { status: 500 });
  }
}

// PATCH /api/presentations/:id — { title?, notes? } saves an edit. The slides are checked and cleaned.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (typeof body.notes === "string" && body.notes.length > 400_000) return NextResponse.json({ ok: false, error: "That presentation is too long to save." }, { status: 413 });
    const presentation = typeof body.notes === "string" ? parsePresentation(body.notes) : undefined;
    if (presentation === null) return NextResponse.json({ ok: false, error: "A presentation needs at least one slide with something on it." }, { status: 400 });
    const title = typeof body.title === "string" ? body.title : undefined;
    if (title === undefined && !presentation) return NextResponse.json({ ok: false, error: "Nothing to save." }, { status: 400 });
    const { id } = await params;
    const saved = await updatePresentation(user.id, id, { title, presentation });
    if (!saved) return NextResponse.json({ ok: false, error: "Presentation not found." }, { status: 404 });
    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    console.error("[Presentations] update failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to save your changes." }, { status: 500 });
  }
}

// DELETE /api/presentations/:id — remove one of the user's presentations.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const { id } = await params;
    if (!(await deletePresentation(user.id, id))) return NextResponse.json({ ok: false, error: "Presentation not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[Presentations] delete failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to delete that presentation." }, { status: 500 });
  }
}
