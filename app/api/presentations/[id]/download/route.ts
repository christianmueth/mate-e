import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { presentationToPptx } from "@/lib/presentationPptx";
import { getPresentation } from "@/lib/presentations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/presentations/:id/download — the presentation as an editable PowerPoint file.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const { id } = await params;
    const item = await getPresentation(user.id, id);
    if (!item) return NextResponse.json({ ok: false, error: "Presentation not found." }, { status: 404 });
    const file = await presentationToPptx(item.title, item.presentation);
    const name = item.title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "presentation";
    return new NextResponse(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        // The plain name is for old browsers; the encoded one keeps accents.
        "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}.pptx"; filename*=UTF-8''${encodeURIComponent(name)}.pptx`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[Presentations] download failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to create the PowerPoint file." }, { status: 500 });
  }
}
