import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { deleteCapture } from "@/lib/captures";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
