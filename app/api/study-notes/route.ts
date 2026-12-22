/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse, after } from "next/server";
import { track } from "@/lib/analytics";
import { auth } from "@clerk/nextjs/server";
import { callLLMResult } from "@/lib/aiClient";
import { prisma, safeUpsertUser } from "@/lib/db";
import { assignCaptureSlug, WORKSPACE_BRIEFING_CARD_QUESTION } from "@/lib/captures";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { cleanText, cleanTypedText, extractTextFromSource, truncate } from "@/lib/captureSource";
import { CHART_FORMAT } from "@/lib/charts";
import { isOwnBlobImageUrl } from "@/lib/presentationContent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MODEL = "gpt-4o-mini";

const FENCE = "```";

async function generateStudyNotesWithOpenAI(source: string, images: string[] = [], instructions = ""): Promise<string | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error("[StudyNotes] OPENAI_API_KEY missing");
    return null;
  }
  
  const systemPrompt = `You are an expert workspace strategist. Given source material, create a professional Workspace Briefing in clean Markdown.

The briefing must contain these sections in this order:

## Executive Summary
- Summarize the most important context, conclusions, and why this material matters.

## Key Decisions
- Call out important choices, tradeoffs, open decisions, and unresolved questions.

## Action Items
- Extract practical next steps, owners if obvious, and immediate follow-through items.

## Risks & Unknowns
- Identify blockers, ambiguities, dependencies, missing information, and execution risks.

## Important Entities
- List important people, systems, timelines, teams, vendors, projects, or clients mentioned.

## Suggested Follow-Ups
- Recommend investigations, clarifications, or validation steps that should happen next.

Instructions:
- Keep the tone operational, concise, and decision-oriented.
- Prefer actionability over academic explanation.
- Use bullet points where useful.
- Do not frame the output as study notes, tutoring, or exam prep.
- If a section has limited evidence, say that clearly instead of inventing content.
- If the user says what they want (a focus, an audience, a chart), follow it within these sections.

Charts:
- When the material has data worth seeing (a table, a spreadsheet, or several comparable figures such as amounts by category, values over time or shares of a whole) and a picture makes it clearer, or the user asks for a chart or graph, add a "## Key Numbers" section right after the Executive Summary with 1 to 3 charts.
- Write each chart as a fenced block: a line with ${FENCE}chart, the chart JSON, then a line with ${FENCE}. Follow it with one sentence on what it shows.
- Chart JSON: ${CHART_FORMAT}
- Use the exact numbers in the material (for a data file, its rows or the totals worked out for you). Leave charts out when there are no real numbers to show.`;

  const asked = instructions ? `What the user asked for: ${instructions}\n\n` : "";
  const userPrompt = asked + (images.length
    ? `Create a Workspace Briefing from the attached image${images.length === 1 ? "" : "s"}${source ? " and the notes below" : ""}. Read any text in the images and describe what they show where it matters (diagrams, whiteboards, screenshots, documents).${source ? `\n\nNotes:\n${truncate(source)}` : ""}`
    : `Create a Workspace Briefing for the following material:\n\n${truncate(source)}`);

  try {
    console.log("[StudyNotes] Calling OpenAI API...");
    
    const messages = [
      { role: "system" as const, content: systemPrompt },
      {
        role: "user" as const,
        content: images.length
          ? [{ type: "text" as const, text: userPrompt }, ...images.map((url) => ({ type: "image_url" as const, image_url: { url, detail: "high" as const } }))]
          : userPrompt,
      },
    ];
    
    const result = await callLLMResult(messages, 4000, 0.7, { run: { feature: "study_notes" } });
    if (!result.ok) {
      if (result.reason === "TIMEOUT" && String(result.lastStatus || "").toUpperCase() === "IN_QUEUE") {
        const err: any = new Error("AI generation is queued and did not start yet. Try again in a minute.");
        err.code = "AI_IN_QUEUE";
        err.jobId = result.jobId;
        err.lastStatus = result.lastStatus;
        throw err;
      }
      console.error("[StudyNotes] OpenAI call failed:", result.reason, result.httpStatus || "");
      return null;
    }

    const content = result.content;

    console.log(`[StudyNotes] Generated ${content.length} characters of notes`);
    return content.trim();
  } catch (err: any) {
    console.error("[StudyNotes] OpenAI error:", err.message);
    return null;
  }
}

const MAX_SOURCE_IMAGES = 4;

function imageAlt(name: string | undefined, index: number) {
  return (name || `Source image ${index + 1}`).replace(/[\[\]\n\r]/g, " ").slice(0, 100);
}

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

    // Images (uploaded to our Blob store first) are read by the model, and the briefing
    // shows them at the top so the picture stays with what was said about it.
    const images = fd.getAll("imageUrl").map(String).filter(isOwnBlobImageUrl).slice(0, MAX_SOURCE_IMAGES);
    const imageNames = fd.getAll("imageName").map(String);

    // Extract content
    const { text, title, source } = images.length
      ? {
          text: truncate(cleanTypedText(String(fd.get("source") || ""))),
          title: String(fd.get("title") || "") || (imageNames[0] ? `Capture: ${imageNames[0]}` : "Image capture"),
          source: "image",
        }
      : await extractTextFromSource(fd);
    console.log(`[StudyNotes] Generating notes for: ${title} (source: ${source}, ${text.length} chars, ${images.length} images)`);

    // Generate study notes
    let notes: string | null = null;
    try {
      const instructions = cleanText(String(fd.get("instructions") || "")).slice(0, 3_000);
      notes = await generateStudyNotesWithOpenAI(text, images, instructions);
      if (notes && images.length) notes = `${images.map((url, index) => `![${imageAlt(imageNames[index], index)}](${url})`).join("\n\n")}\n\n${notes}`;
    } catch (e: any) {
      if (e?.code === "AI_IN_QUEUE") {
        return NextResponse.json(
          {
            error: "AI generation did not start within the request time limit. Please retry shortly.",
            code: "AI_IN_QUEUE",
            jobId: e?.jobId || null,
            lastStatus: e?.lastStatus || null,
          },
          { status: 503 }
        );
      }
      throw e;
    }
    
    if (!notes) {
      return NextResponse.json(
        { error: "Failed to generate study notes" },
        { status: 500 }
      );
    }

    let deckId: string | null = null;
    let slug: string | null = null;
    let persisted = false;
    try {
      const userRow = await safeUpsertUser(authResult.userId, { id: true });
      if (userRow) after(() => track(userRow.id, "ai_request", { properties: { feature: "study_notes" } }));
      if (userRow) {
        const project = await getActiveWorkspaceProject(userRow.id).catch(() => null);
        const deck = await prisma.deck.create({
          data: {
            title,
            userId: userRow.id,
            projectId: project?.id ?? null,
            source,
            cards: {
              create: {
                question: WORKSPACE_BRIEFING_CARD_QUESTION,
                answer: notes,
              },
            },
          },
          select: { id: true },
        });
        deckId = deck.id;
        persisted = true;
        slug = await assignCaptureSlug(userRow.id, deck.id, title).catch(() => null);
      }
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
    });

  } catch (error: any) {
    console.error("[StudyNotes] Error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to generate study notes" },
      { status: 500 }
    );
  }
}
