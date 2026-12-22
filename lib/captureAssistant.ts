import { marked } from "marked";
import { callLLMResult } from "@/lib/aiClient";
import { HTML_MARKER, htmlBody, isHtmlNotes } from "@/lib/captureContent";
import { MAX_CAPTURE_TITLE } from "@/lib/captures";
import { CHART_FORMAT } from "@/lib/charts";

/**
 * Capture editing assistant: revises one capture's title and text from a plain-language
 * instruction. Returns a proposal; nothing is saved here (the page applies it with PATCH,
 * so the person always sees the change before it lands and can undo it).
 */

export const MAX_ASSISTANT_INSTRUCTION = 2_000;
// Text sent to the model, with images swapped for short placeholders.
const MAX_ASSISTANT_INPUT = 40_000;

export type AssistantTurn = { role: "user" | "assistant"; content: string };

export type CaptureRevision =
  | { ok: true; changed: true; title: string; notes: string; summary: string }
  | { ok: true; changed: false; reply: string }
  | { ok: false; error: string; status: number };

const SYSTEM_PROMPT = `You are Mate-E's capture editor. A capture is a person's saved notes or briefing. You edit it the way a careful human editor would, following the person's instruction.

You receive the capture's title and its body as HTML. Reply with JSON only, in one of two shapes:
1. When the instruction asks for a change: {"changed": true, "title": "<title>", "html": "<full revised body>", "summary": "<one or two sentences on what you changed>"}
2. When it is a question or needs no edit: {"changed": false, "reply": "<a short, direct answer>"}

Rules for edits:
- Return the WHOLE revised body in "html", not a fragment or a diff.
- Change only what the instruction asks for. Keep everything else word for word, including structure, headings, links and formatting.
- Keep the person's facts. Never invent figures, quotes, dates or sources. If something is missing, say so in "summary" instead of making it up.
- Keep every <img data-ref="..."> tag exactly as given, in a sensible place, unless the person asks to remove an image.
- Use simple HTML only: p, h1, h2, h3, ul, ol, li, strong, em, u, s, a, blockquote, code, pre, br, hr, img. No scripts, no styles, no classes except on charts.
- A chart is <pre><code class="language-chart">{JSON}</code></pre> and the page draws it. Keep charts as they are unless asked. When the person asks for a chart, graph or visual of numbers in the capture, add one in this form, JSON: ${CHART_FORMAT}
- Keep the title unless the instruction asks for a new one or the edit changes what the capture is about. Titles are under 120 characters.
- Write in the same language and voice as the capture.`;

/** Swap images for placeholders so the model can't mangle long URLs, and restore them after. */
function stashImages(html: string) {
  const images: string[] = [];
  const text = html.replace(/<img\b[^>]*>/gi, (tag) => {
    images.push(tag);
    return `<img data-ref="IMG${images.length}">`;
  });
  return { text, images };
}

function restoreImages(html: string, images: string[]) {
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    const ref = /data-ref\s*=\s*["']?IMG(\d+)/i.exec(tag);
    const original = ref ? images[Number(ref[1]) - 1] : undefined;
    return original ?? ""; // drop images the model made up
  });
}

function captureHtml(notes: string) {
  return isHtmlNotes(notes) ? htmlBody(notes) : (marked.parse(notes, { async: false }) as string);
}

function parseJson(text: string): Record<string, unknown> | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function reviseCapture(input: {
  title: string;
  notes: string;
  instruction: string;
  history?: AssistantTurn[];
  userId?: string | null;
  projectId?: string | null;
}): Promise<CaptureRevision> {
  const instruction = input.instruction.trim().slice(0, MAX_ASSISTANT_INSTRUCTION);
  if (!instruction) return { ok: false, error: "Tell Mate-E what to change.", status: 400 };

  const { text, images } = stashImages(captureHtml(input.notes));
  if (text.length > MAX_ASSISTANT_INPUT) {
    return { ok: false, error: "This capture is too long for the assistant. Edit it by hand, or split it into smaller captures.", status: 413 };
  }

  const history = (input.history ?? [])
    .filter((turn) => (turn.role === "user" || turn.role === "assistant") && typeof turn.content === "string" && turn.content.trim())
    .slice(-6)
    .map((turn) => ({ role: turn.role, content: turn.content.slice(0, 1_000) }));

  const result = await callLLMResult(
    [
      { role: "system", content: SYSTEM_PROMPT },
      ...history,
      { role: "user", content: `Title: ${input.title}\n\nBody (HTML):\n${text}\n\nInstruction: ${instruction}` },
    ],
    12_000,
    0.3,
    {
      responseFormat: { type: "json_object" },
      timeoutMs: 120_000,
      run: { feature: "capture_assistant", userId: input.userId, projectId: input.projectId ?? null },
    },
  );
  if (!result.ok) return { ok: false, error: "Mate-E couldn't edit this right now. Try again in a moment.", status: 502 };

  const data = parseJson(result.content);
  if (!data) return { ok: false, error: "Mate-E's answer didn't come through. Try again.", status: 502 };

  if (data.changed === false || typeof data.html !== "string" || !data.html.trim()) {
    const reply = typeof data.reply === "string" && data.reply.trim() ? data.reply.trim() : typeof data.summary === "string" ? data.summary.trim() : "";
    return { ok: true, changed: false, reply: reply || "I didn't find anything to change. Try describing the edit you want." };
  }

  const title = (typeof data.title === "string" ? data.title : input.title).replace(/\s+/g, " ").trim().slice(0, MAX_CAPTURE_TITLE) || input.title;
  const html = restoreImages(data.html.trim(), images);
  const summary = typeof data.summary === "string" && data.summary.trim() ? data.summary.trim().slice(0, 600) : "Here's the revised capture.";
  // The page sanitizes this before showing or saving it, like every other capture edit.
  return { ok: true, changed: true, title, notes: `${HTML_MARKER}${html}`, summary };
}
