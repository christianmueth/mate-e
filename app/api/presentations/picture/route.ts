import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { findPhoto, generateIllustration, illustrationProblem, imageGenerationAvailable } from "@/lib/slideImages";
import { getTutorChatEntitlement } from "@/lib/subscriptionAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// POST /api/presentations/picture {kind: "photo", query} or {kind: "illustration", prompt, style?}:
// one picture for a slide, stored where slides can show it: a free-to-use photo from the web
// (credited) or an AI illustration.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const body = (await request.json().catch(() => null)) as { kind?: string; query?: string; prompt?: string; style?: string; exclude?: string[] } | null;
    const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
    if (body?.kind === "illustration") {
      const entitlement = await getTutorChatEntitlement(clerkUserId);
      if (entitlement.locked) return NextResponse.json({ ok: false, error: entitlement.message, code: "SUBSCRIPTION_REQUIRED" }, { status: 402 });
      const prompt = text(body.prompt, 500);
      if (prompt.length < 3) return NextResponse.json({ ok: false, error: "Describe the picture in a few words." }, { status: 400 });
      if (!imageGenerationAvailable()) return NextResponse.json({ ok: false, error: "AI pictures aren't available right now." }, { status: 503 });
      const image = await generateIllustration(prompt, { userId: user.id, timeoutMs: 100_000, style: text(body.style, 300) || undefined });
      if (!image) return NextResponse.json({ ok: false, error: `The picture couldn't be made${illustrationProblem() ? ` (the image service answered: ${illustrationProblem()})` : ""}. Try again or describe it differently.` }, { status: 502 });
      return NextResponse.json({ ok: true, image });
    }
    const query = text(body?.query, 100);
    if (query.length < 2) return NextResponse.json({ ok: false, error: "Type what the photo should show." }, { status: 400 });
    const image = await findPhoto(query, 30_000, { exclude: Array.isArray(body?.exclude) ? body.exclude.filter((item): item is string => typeof item === "string").slice(0, 20) : [] });
    if (!image) return NextResponse.json({ ok: false, error: "No free-to-use photo turned up for that. Try other words, or make an AI picture." }, { status: 404 });
    return NextResponse.json({ ok: true, image });
  } catch (error) {
    console.error("[Presentations] picture failed:", error);
    return NextResponse.json({ ok: false, error: "Couldn't get a picture right now. Try again." }, { status: 500 });
  }
}
