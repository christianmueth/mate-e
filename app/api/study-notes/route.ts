/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse, after } from "next/server";
import { track } from "@/lib/analytics";
import { auth } from "@clerk/nextjs/server";
import { prisma, safeUpsertUser } from "@/lib/db";
import { assignCaptureSlug, WORKSPACE_BRIEFING_CARD_QUESTION } from "@/lib/captures";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { cleanText, cleanTypedText, extractTextFromSource, truncate } from "@/lib/captureSource";
import { CaptureWriteError, writeCapture } from "@/lib/captureWriter";
import { isOwnBlobImageUrl, type SlideImage } from "@/lib/presentationContent";
import { presentationContext } from "@/lib/presentations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Planning, web research, photos, writing and the fact check can take a couple of minutes.
export const maxDuration = 300;

const MAX_SOURCE_IMAGES = 4;

function imageAlt(name: string | undefined, index: number) {
  return (name || `Source image ${index + 1}`).replace(/[\[\]\n\r]/g, " ").replace(/\.[a-z0-9]+$/i, "").slice(0, 100);
}

// POST /api/study-notes — the Capture form (notes, a document, captions or pictures, and what the
// user asked for): writes the piece they asked for (a script, an email, a report, a briefing...)
// from it, the project's context and files, web research and photos, checks it, and saves it.
export async function POST(req: Request) {
  try {
    const authResult = await auth();
    if (!authResult.userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // In production we should not silently fail if OpenAI isn't configured.
    if (process.env.NODE_ENV === "production") {
      const missingApiKey = !process.env.OPENAI_API_KEY;
      if (missingApiKey) {
        return NextResponse.json(
          {
            error: "OpenAI is not configured on the server. Set OPENAI_API_KEY in Vercel environment variables.",
            code: "OPENAI_NOT_CONFIGURED",
            missing: {
              OPENAI_API_KEY: missingApiKey,
            },
            vercel: {
              VERCEL_ENV: process.env.VERCEL_ENV || null,
              VERCEL_GIT_COMMIT_REF: process.env.VERCEL_GIT_COMMIT_REF || null,
              VERCEL_GIT_COMMIT_SHA: process.env.VERCEL_GIT_COMMIT_SHA || null,
            },
          },
          { status: 500 }
        );
      }
    }

    const fd = await req.formData();
    const userRow = await safeUpsertUser(authResult.userId, { id: true });
    if (!userRow) return NextResponse.json({ error: "Storage is unavailable right now. Try again in a moment." }, { status: 503 });

    // Pictures the user attached (uploaded to our store first) are read closely and all go in.
    const imageNames = fd.getAll("imageName").map(String);
    const images: SlideImage[] = fd.getAll("imageUrl").map(String)
      .map((url, index) => ({ url, width: 1600, height: 900, alt: imageAlt(imageNames[index], index) }))
      .filter((image) => isOwnBlobImageUrl(image.url))
      .slice(0, MAX_SOURCE_IMAGES);

    // Typed notes go with pictures; an attached document's text (and its pictures) otherwise,
    // with what was typed beside it as the request.
    let material = truncate(cleanTypedText(String(fd.get("source") || "")));
    let title = String(fd.get("title") || "") || (imageNames[0] ? imageAlt(imageNames[0], 0) : "Capture");
    let source = images.length ? "image" : "text";
    let fileImages: SlideImage[] = [];
    if (!images.length) {
      const extracted = await extractTextFromSource(fd);
      material = extracted.text;
      title = extracted.title || title;
      source = extracted.source;
      if (extracted.file) {
        const { imagesInFile, readSlideshow, storeSlideImage } = await import("@/lib/slideImages");
        const name = extracted.file.name;
        const slideshow = source === "pptx" ? await readSlideshow(extracted.file.buffer, 6).catch(() => null) : null;
        if (slideshow) {
          material = `The user's slideshow "${name}":\n\n${slideshow.text}`.slice(0, 40_000);
          fileImages = (await Promise.all(slideshow.pictures.map((picture) => storeSlideImage(picture, `From slide ${picture.slide} of their slideshow${picture.slideTitle ? ` ("${picture.slideTitle.slice(0, 60)}")` : ""}`)))).filter((image): image is SlideImage => Boolean(image));
        } else {
          const inside = await imagesInFile(extracted.file.buffer, name, 4).catch(() => []);
          fileImages = (await Promise.all(inside.map((image, at) => storeSlideImage(image, `Picture ${at + 1} from ${name}`)))).filter((image): image is SlideImage => Boolean(image));
        }
      }
      const instructions = cleanText(String(fd.get("instructions") || "")).slice(0, 3_000);
      if (instructions) material = `What the user asked for: ${instructions}\n\nMaterial:\n${material}`;
    }
    if (!material && !images.length) return NextResponse.json({ error: "Mate-E couldn't find any text in that. Add some notes or try another file." }, { status: 400 });
    console.log(`[Capture] writing from ${source}: ${material.length} chars, ${images.length} pictures, ${fileImages.length} from the file`);

    const project = await getActiveWorkspaceProject(userRow.id).catch(() => null);
    const about = project ? await presentationContext(userRow.id, project.id).catch(() => null) : null;
    let written: Awaited<ReturnType<typeof writeCapture>>;
    try {
      written = await writeCapture({ material, images, fileImages, context: about?.context, files: about?.files, fallbackTitle: title, userId: userRow.id, projectId: project?.id ?? null, timeoutMs: 270_000 });
    } catch (error) {
      if (error instanceof CaptureWriteError) return NextResponse.json({ error: error.message }, { status: error.status });
      throw error;
    }
    const notes = written.notes;
    title = written.title;
    after(() => track(userRow.id, "ai_request", { projectId: project?.id, properties: { feature: "study_notes", kind: written.kind || null } }));

    let deckId: string | null = null;
    let slug: string | null = null;
    let persisted = false;
    try {
      const deck = await prisma.deck.create({
        data: {
          title,
          userId: userRow.id,
          projectId: project?.id ?? null,
          source,
          kind: written.kind || null,
          made: written.made,
          cards: { create: { question: WORKSPACE_BRIEFING_CARD_QUESTION, answer: notes } },
        },
        select: { id: true },
      });
      deckId = deck.id;
      persisted = true;
      slug = await assignCaptureSlug(userRow.id, deck.id, title).catch(() => null);
    } catch (persistError) {
      console.error("[StudyNotes] Failed to persist workspace briefing:", persistError);
    }
    return NextResponse.json({
      success: true,
      notes,
      title,
      source,
      deckId,
      slug,
      persisted,
      kind: written.kind,
      made: written.made,
    });

  } catch (error: any) {
    console.error("[StudyNotes] Error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to generate study notes" },
      { status: 500 }
    );
  }
}
