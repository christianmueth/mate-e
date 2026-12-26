import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { safeTimeZone } from "@/lib/assistant/time";
import { DRAFT_TEMPLATES, DraftError, draftDocument, type DraftTemplate } from "@/lib/drafts";
import { getTutorChatEntitlement } from "@/lib/subscriptionAccess";
import { webResearchAvailable } from "@/lib/webResearch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A presentation plans, researches, finds pictures and writes its slides: up to a few minutes.
export const maxDuration = 300;

// GET /api/drafts — the templates and whether web research is available.
export async function GET() {
  return NextResponse.json({
    ok: true,
    templates: Object.entries(DRAFT_TEMPLATES).map(([id, template]) => ({ id, label: template.label })),
    research: webResearchAvailable(),
  });
}

// POST /api/drafts — { goalId, template, notes?, research?, timeZone? } writes a document for
// the goal ("Draft this") and saves it as a capture (briefing or presentation) linked to the goal. Counts as one AI request.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const entitlement = await getTutorChatEntitlement(clerkUserId);
    if (entitlement.locked) return NextResponse.json({ ok: false, error: entitlement.message, code: "SUBSCRIPTION_REQUIRED" }, { status: 402 });

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const template = typeof body.template === "string" && body.template in DRAFT_TEMPLATES ? (body.template as DraftTemplate) : null;
    if (!template) return NextResponse.json({ ok: false, error: "Choose what to draft." }, { status: 400 });
    if (typeof body.goalId !== "string" || !body.goalId) return NextResponse.json({ ok: false, error: "Choose a goal." }, { status: 400 });
    const draft = await draftDocument(user.id, {
      goalId: body.goalId,
      template,
      notes: typeof body.notes === "string" ? body.notes : "",
      research: body.research === true,
      to: typeof body.to === "string" ? body.to : undefined,
      contactName: typeof body.contactName === "string" ? body.contactName : undefined,
      timeZone: safeTimeZone(body.timeZone),
    });
    return NextResponse.json({ ok: true, ...draft }, { status: 201 });
  } catch (error) {
    if (error instanceof DraftError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Drafts] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to write the draft." }, { status: 500 });
  }
}
