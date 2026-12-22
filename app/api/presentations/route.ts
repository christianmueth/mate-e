import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { runAfterResponse, track } from "@/lib/analytics";
import { cleanText, cleanTypedText, extractTextFromSource, truncate } from "@/lib/captureSource";
import { isOwnBlobImageUrl, type SlideImage } from "@/lib/presentationContent";
import { buildPresentation, listPresentations, PresentationError, savePresentation } from "@/lib/presentations";
import { presentationHref } from "@/lib/routes";
import { getTutorChatEntitlement } from "@/lib/subscriptionAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_SOURCE_IMAGES = 4;

// GET /api/presentations?q= — the signed-in user's presentations in this project, newest first.
export async function GET(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const query = new URL(request.url).searchParams.get("q") || "";
    const project = await getActiveWorkspaceProject(user.id);
    return NextResponse.json({ ok: true, captures: await listPresentations(user.id, { projectId: project.id, query }) });
  } catch (error) {
    console.error("[Presentations] list failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load presentations." }, { status: 500 });
  }
}

// POST /api/presentations — the Capture form's data (notes, document, captions or pictures):
// builds a presentation from it and saves it. Counts as one AI request.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const entitlement = await getTutorChatEntitlement(clerkUserId);
    if (entitlement.locked) return NextResponse.json({ ok: false, error: entitlement.message, code: "SUBSCRIPTION_REQUIRED" }, { status: 402 });

    const fd = await request.formData();
    const names = fd.getAll("imageName").map(String);
    const widths = fd.getAll("imageWidth").map(Number);
    const heights = fd.getAll("imageHeight").map(Number);
    const images: SlideImage[] = fd.getAll("imageUrl").map(String)
      .map((url, index) => ({ url, width: widths[index] || 1600, height: heights[index] || 900, alt: (names[index] ?? "").replace(/\.[a-z0-9]+$/i, "").slice(0, 100) }))
      .filter((image) => isOwnBlobImageUrl(image.url))
      .slice(0, MAX_SOURCE_IMAGES);

    let material = truncate(cleanTypedText(String(fd.get("source") || "")));
    let source = "image";
    if (!images.length) {
      const extracted = await extractTextFromSource(fd).catch(() => null);
      if (!extracted) return NextResponse.json({ ok: false, error: "Mate-E couldn't find any text in that. Add some notes or try another file." }, { status: 400 });
      material = extracted.text;
      source = extracted.source;
      // Notes typed beside an attached file say what the presentation should be.
      const instructions = cleanText(String(fd.get("instructions") || "")).slice(0, 3_000);
      if (instructions) material = `What the user asked for: ${instructions}\n\nMaterial:\n${material}`;
    }

    const project = await getActiveWorkspaceProject(user.id).catch(() => null);
    const { title, presentation } = await buildPresentation({
      material, images, feature: "presentation", userId: user.id, projectId: project?.id ?? null, fallbackTitle: String(fd.get("title") || ""),
    });
    const saved = await savePresentation(user.id, { title, presentation, projectId: project?.id ?? null, source });
    runAfterResponse(() => track(user.id, "ai_request", { projectId: project?.id, properties: { feature: "presentation", slides: presentation.slides.length } }));
    return NextResponse.json({ ok: true, id: saved.id, slug: saved.slug, title, slides: presentation.slides.length, href: presentationHref(saved.id, saved.slug) }, { status: 201 });
  } catch (error) {
    if (error instanceof PresentationError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Presentations] build failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to build the presentation." }, { status: 500 });
  }
}
