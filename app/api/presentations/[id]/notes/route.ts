import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { presentationNotesDocx } from "@/lib/notesDocx";
import { getPresentation } from "@/lib/presentations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/presentations/:id/notes — the speaker notes as a Word document. (The PowerPoint file
// has them too, under each slide.)
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const { id } = await params;
    const item = await getPresentation(user.id, id);
    if (!item) return NextResponse.json({ ok: false, error: "Presentation not found." }, { status: 404 });
    const file = await presentationNotesDocx(item.title, item.presentation);
    const name = `${item.title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 70) || "presentation"} - speaker notes`;
    return new NextResponse(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}.docx"; filename*=UTF-8''${encodeURIComponent(name)}.docx`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[Presentations] notes download failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to create the notes file." }, { status: 500 });
  }
}
