import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { buildWorkspaceConstitutionPrompt } from "@/lib/workspaceConstitution";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Fast models first. gpt-image-1 was retired; a model the key cannot use is skipped.
const DEFAULT_IMAGE_MODELS = ["gpt-image-2.6-flare", "gpt-image-2.5-flare", "gpt-image-2"];

function isMissingModel(status: number, message: string) {
  return status === 404 || (status === 400 && /does not exist|not found|unsupported model|invalid model/i.test(message)) || status === 403;
}

type WhiteboardImageRequest = {
  prompt?: string;
  workspaceGoal?: string;
  boardSummary?: string;
  annotations?: string[];
};

function clean(value: unknown) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function buildPrompt(body: WhiteboardImageRequest) {
  const rawPrompt = clean(body.prompt);
  const workspaceGoal = clean(body.workspaceGoal);
  const boardSummary = clean(body.boardSummary);
  const annotations = (body.annotations || []).map(clean).filter(Boolean).slice(0, 6);

  return buildWorkspaceConstitutionPrompt([
    "Create a single image for a human-operated workspace whiteboard.",
    "The image should help explain, plan, or visualize the requested idea.",
    "Prefer clean diagrammatic or sketch-friendly visuals over photorealism unless the prompt clearly asks for realism.",
    "Do not include watermarks, logos, UI chrome, or embedded text paragraphs.",
    rawPrompt ? `Requested image: ${rawPrompt}` : "Requested image: visualize the workspace idea.",
    workspaceGoal ? `Workspace goal: ${workspaceGoal}` : null,
    boardSummary ? `Current board: ${boardSummary}` : null,
    annotations.length ? `Board notes: ${annotations.join(" | ")}` : null,
    "Output only the image via the model response. Do not describe it in text.",
  ].filter(Boolean) as string[]);
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function POST(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ ok: false, error: "Sign in to generate images." }, { status: 401 });
    }

    const body = (await req.json()) as WhiteboardImageRequest;
    const prompt = clean(body.prompt);
    if (!prompt) {
      return NextResponse.json({ ok: false, error: "An image prompt is required." }, { status: 400 });
    }

    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json({ ok: false, error: "Image generation is not configured." }, { status: 500 });
    }

    const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
    const configured = process.env.OPENAI_IMAGE_MODEL?.trim();
    const models = configured ? [configured, ...DEFAULT_IMAGE_MODELS.filter((model) => model !== configured)] : DEFAULT_IMAGE_MODELS;
    const fullPrompt = buildPrompt(body);
    let lastError = "Image generation failed.";
    let lastStatus = 500;

    for (const model of models) {
      const response = await fetchWithTimeout(
        `${baseUrl}/images/generations`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          // JPEG at medium quality keeps the image ~100-200 KB, small enough to live on the board.
          body: JSON.stringify({ model, prompt: fullPrompt, size: "1024x1024", quality: "medium", output_format: "jpeg" }),
        },
        50_000
      );

      const data = await response.json().catch(() => null) as Record<string, unknown> | null;
      if (!response.ok) {
        const message = typeof data?.error === "object" && typeof (data.error as Record<string, unknown>).message === "string"
          ? (data.error as Record<string, unknown>).message as string
          : "Image generation failed.";
        console.warn(`[whiteboard-image] ${model} failed: ${response.status} ${message.slice(0, 200)}`);
        lastError = message;
        lastStatus = response.status || 500;
        if (isMissingModel(response.status, message)) continue;
        break;
      }

      const first = Array.isArray(data?.data) ? data.data[0] as Record<string, unknown> | undefined : undefined;
      const b64 = typeof first?.b64_json === "string" ? first.b64_json : null;
      const url = typeof first?.url === "string" ? first.url : null;
      if (!b64 && !url) {
        return NextResponse.json({ ok: false, error: "Image generation returned no image data." }, { status: 502 });
      }
      const format = typeof data?.output_format === "string" ? data.output_format : "jpeg";
      const imageUrl = b64 ? `data:image/${format === "jpg" ? "jpeg" : format};base64,${b64}` : url;
      return NextResponse.json({ ok: true, imageUrl, model });
    }

    const friendly = lastStatus === 400 && /safety|policy|moderation/i.test(lastError)
      ? "That prompt was blocked by the image safety filter. Try rewording it."
      : lastStatus === 429
        ? "Image generation is busy right now. Try again in a minute."
        : "Image generation is unavailable right now.";
    return NextResponse.json({ ok: false, error: friendly }, { status: lastStatus >= 500 ? 502 : lastStatus });
  } catch (error) {
    const message = error instanceof Error && error.name === "AbortError"
      ? "Image generation timed out. Try a simpler prompt."
      : "Image generation failed.";
    console.error("[whiteboard-image] error:", error);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
