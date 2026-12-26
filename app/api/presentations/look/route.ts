import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { callLLMResult } from "@/lib/aiClient";
import { safeUpsertUser } from "@/lib/db";
import { normalizeStyle } from "@/lib/presentationContent";
import { STYLE_FORMAT } from "@/lib/presentations";
import { websiteLook } from "@/lib/siteLook";
import { getTutorChatEntitlement } from "@/lib/subscriptionAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DESIGN_RULES = `You design the look of a slide deck from a description (a mood, a brand, a style, an era, a place, a film or a palette). Reply with JSON only: {"style": {...}} where
${STYLE_FORMAT}
Follow the description closely and make the look unmistakably that; name it with a short label.`;

// POST /api/presentations/look {url} — a look taken from a website's colors and fonts;
// {description, subject?} — a look designed by Mate-E from a few words ("Wes Anderson pastels").
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const body = (await request.json().catch(() => null)) as { url?: string; description?: string; subject?: string } | null;
    const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

    const url = text(body?.url, 300);
    if (url) {
      if (!/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(url)) return NextResponse.json({ ok: false, error: "That doesn't look like a website address." }, { status: 400 });
      const style = await websiteLook(url).catch(() => null);
      if (!style) return NextResponse.json({ ok: false, error: "Couldn't read that website's colors. Check the address, or describe the look instead." }, { status: 404 });
      return NextResponse.json({ ok: true, style });
    }

    const description = text(body?.description, 300);
    if (description.length < 3) return NextResponse.json({ ok: false, error: "Describe the look in a few words, or paste a website." }, { status: 400 });
    const entitlement = await getTutorChatEntitlement(clerkUserId);
    if (entitlement.locked) return NextResponse.json({ ok: false, error: entitlement.message, code: "SUBSCRIPTION_REQUIRED" }, { status: 402 });
    const answer = await callLLMResult(
      [{ role: "system", content: DESIGN_RULES }, { role: "user", content: `Look: ${description}${text(body?.subject, 200) ? `\nThe deck is about: ${text(body?.subject, 200)}` : ""}` }],
      700,
      0.8,
      { responseFormat: { type: "json_object" }, timeoutMs: 40_000, run: { feature: "presentation_look", userId: user.id } },
    );
    let data: Record<string, unknown> | null = null;
    try {
      data = answer.ok ? (JSON.parse(answer.content) as Record<string, unknown>) : null;
    } catch {
      data = null;
    }
    const style = normalizeStyle(data?.style ?? data);
    if (!style) return NextResponse.json({ ok: false, error: "Couldn't design that look right now. Try again or describe it differently." }, { status: 502 });
    return NextResponse.json({ ok: true, style });
  } catch (error) {
    console.error("[Presentations] look failed:", error);
    return NextResponse.json({ ok: false, error: "Couldn't make that look right now." }, { status: 500 });
  }
}
