import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { getPresentation, illustratePresentation, mergePictures, newPictureLog, recordPictureLog, updatePresentation } from "@/lib/presentations";
import type { Presentation } from "@/lib/presentationContent";
import { getTutorChatEntitlement } from "@/lib/subscriptionAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Photos are quick; AI illustrations can take a minute or more each (they're made at the same time).
export const maxDuration = 300;

// POST /api/presentations/:id/pictures — finds photos or makes illustrations for the slides that
// have none, puts them in place and saves the deck. Pictures already there are kept.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  let failedUser: string | null = null;
  let failedDeck: Presentation | null = null;
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const entitlement = await getTutorChatEntitlement(clerkUserId);
    if (entitlement.locked) return NextResponse.json({ ok: false, error: entitlement.message, code: "SUBSCRIPTION_REQUIRED" }, { status: 402 });
    const { id } = await params;
    const item = await getPresentation(user.id, id);
    if (!item) return NextResponse.json({ ok: false, error: "Presentation not found." }, { status: 404 });
    [failedUser, failedDeck] = [user.id, item.presentation];
    const { presentation: illustrated, added, note } = await illustratePresentation(structuredClone(item.presentation), { userId: user.id, projectId: item.projectId ?? null, timeoutMs: 240_000 });
    // The deck may have been edited meanwhile: the new pictures go onto the latest version.
    const latest = (await getPresentation(user.id, id))?.presentation ?? item.presentation;
    const presentation = mergePictures(latest, item.presentation, illustrated, note);
    const saved = await updatePresentation(user.id, id, { presentation });
    if (!saved) return NextResponse.json({ ok: false, error: "Presentation not found." }, { status: 404 });
    return NextResponse.json({ ok: true, added, note, notes: JSON.stringify(presentation) });
  } catch (error) {
    console.error("[Presentations] adding pictures failed:", error);
    // Kept for the picture check page, so a failed pass is visible.
    if (failedUser && failedDeck) await recordPictureLog(failedUser, "add pictures failed", failedDeck, { ...newPictureLog(), steps: [error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300)] }).catch(() => undefined);
    return NextResponse.json({ ok: false, error: "Couldn't add pictures right now. Try again." }, { status: 500 });
  }
}
