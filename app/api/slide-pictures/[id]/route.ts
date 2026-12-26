import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

// GET /api/slide-pictures/:id — a slide picture kept in the database (when the Blob store
// couldn't take it). Public like a Blob address: the id is long and unguessable, and slides,
// PowerPoint files and the AI that looks at a deck's pictures all load it without a session.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9]{20,40}$/.test(id)) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
  const picture = await prisma.slidePicture.findUnique({ where: { id }, select: { contentType: true, bytes: true } }).catch(() => null);
  if (!picture || !/^image\/(jpeg|png|webp|gif)$/.test(picture.contentType)) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
  return new NextResponse(new Uint8Array(picture.bytes), {
    headers: {
      "Content-Type": picture.contentType,
      // A picture never changes under its id.
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
