import { prisma } from "@/lib/db";
import { callLLMResult, type MessageContent } from "@/lib/aiClient";
import { CHART_FORMAT } from "@/lib/charts";
import type { AssistantTurn, CaptureRevision } from "@/lib/captureAssistant";
import { assignCaptureSlug, MAX_CAPTURE_TITLE, type CaptureSummary } from "@/lib/captures";
import { normalizePresentation, parsePresentation, presentationText, slideLines, THEMES, type Presentation, type SlideImage } from "@/lib/presentationContent";

/**
 * Capture presentations. Stored like capture briefings: a Deck with one marker card, whose
 * answer holds the slides as JSON (lib/presentationContent). Built from the Capture tab, from
 * "Draft" on a goal and by background jobs; each downloads as an editable PowerPoint file.
 */
export const PRESENTATION_CARD_QUESTION = "__WORKSPACE_PRESENTATION__";

const isPresentation = { cards: { some: { question: PRESENTATION_CARD_QUESTION } } };
const presentationCard = { where: { question: PRESENTATION_CARD_QUESTION }, orderBy: { createdAt: "asc" as const }, take: 1, select: { id: true, answer: true } };

export class PresentationError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** The slide format, shared by every prompt that writes slides. */
export const SLIDE_FORMAT = `Each slide is {"layout", "title", "notes", ...the fields its layout uses}:
- "title": title, subtitle. The first slide.
- "section": title, subtitle. Only to split decks of more than 12 slides.
- "bullets": title, bullets (2 to 5, at most 14 words each).
- "two_column": title, columns: exactly two of {"heading", "bullets"} (2 to 4 bullets each). For comparisons, before/after, pros/cons.
- "stats": title, stats: 2 to 4 of {"value", "label"}; value is a short figure such as "$40k" or "3x". Only for figures given in the material.
- "chart": title, chart (below), optional subtitle, bullets: 0 to 3 short takeaways. For 3 or more comparable numbers, a trend over time, or shares of a whole, when they are in the material. Use at most 3 chart slides; a few headline figures suit "stats" better.
- "steps": title, steps: 3 to 5 of {"label", "detail"}. For processes, timelines and plans.
- "quote": title, quote, attribution. Only for words really quoted in the material.
- "closing": title, bullets (next steps or the ask). The last slide.
"title" is the slide's point as a short sentence (at most 9 words), not a topic label. "notes" is 1 to 3 sentences the presenter says. Vary the layouts to suit the content.
A chart is ${CHART_FORMAT}`;

const BUILDER_RULES = `You are Mate-E, building a presentation the user can present as it is. You get their material: notes, a document, pictures or instructions. If part of it says what the presentation should be (audience, length, angle), follow that and don't put the instruction on a slide.

Reply with JSON only: {"title": "<name of the presentation>", "slides": [...]}

${SLIDE_FORMAT}

Rules:
- Tell one story: open with why it matters, then the substance, then what happens next.
- Use the length asked for. Otherwise 6 to 12 slides, fewer when the material is short; never pad. At most 25.
- Use only facts from the material. Never invent names, figures, quotes, dates or prices; write a [placeholder] where one is needed.
- When the material has data (a table, a spreadsheet, a series of figures) and a visual would help the story or the user asks for one, show it with "chart" slides built from those exact numbers. When it has no such numbers, use no charts.
- Plain text only: no Markdown, HTML or emoji. Write in the material's language.`;

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim());
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function cleanTitle(value: unknown, fallback: string) {
  return ((typeof value === "string" ? value : "").replace(/\s+/g, " ").trim() || fallback.replace(/\s+/g, " ").trim() || "Presentation").slice(0, MAX_CAPTURE_TITLE);
}

/** Writes the slides from the user's material. Nothing is saved here. */
export async function buildPresentation(input: {
  material: string;
  images?: SlideImage[];
  /** Project facts the slides may use. */
  context?: string;
  fallbackTitle?: string;
  feature: string;
  trigger?: "chat" | "schedule" | "monitor";
  userId?: string | null;
  projectId?: string | null;
  timeoutMs?: number;
}): Promise<{ title: string; presentation: Presentation }> {
  const images = input.images ?? [];
  const text = [
    images.length
      ? `${images.length} picture${images.length === 1 ? " is" : "s are"} attached, numbered from 1. Read what they show. To put one on a slide use {"layout": "image", "title", "image": <its number>, "bullets": up to 4}.`
      : "",
    `Build a presentation from this material:\n\n${input.material || "(only the pictures)"}`,
  ].filter(Boolean).join("\n\n");
  const content: MessageContent = images.length
    ? [{ type: "text", text }, ...images.map((image) => ({ type: "image_url" as const, image_url: { url: image.url, detail: "high" as const } }))]
    : text;

  const result = await callLLMResult(
    [
      { role: "system", content: BUILDER_RULES },
      ...(input.context ? [{ role: "system" as const, content: `Project context:\n${input.context}` }] : []),
      { role: "user", content },
    ],
    7000,
    0.5,
    {
      responseFormat: { type: "json_object" },
      timeoutMs: input.timeoutMs ?? 52_000,
      run: { feature: input.feature, trigger: input.trigger ?? "chat", userId: input.userId, projectId: input.projectId ?? null },
    },
  );
  if (!result.ok) throw new PresentationError("Mate-E couldn't build the presentation right now. Try again in a moment.", 503);
  const data = parseObject(result.content);
  const presentation = normalizePresentation(data, images);
  if (!data || !presentation) throw new PresentationError("The presentation didn't come through. Try again.", 502);

  // Every picture the user gave is in the deck, even if the model didn't place it.
  const used = new Set(presentation.slides.flatMap((slide) => (slide.layout === "image" && slide.image ? [slide.image.url] : [])));
  const missing = images.filter((image) => !used.has(image.url));
  if (missing.length) {
    const extra = normalizePresentation({ slides: missing.map((image) => ({ layout: "image", title: image.alt || "Picture", image })) })?.slides ?? [];
    const at = presentation.slides.at(-1)?.layout === "closing" ? presentation.slides.length - 1 : presentation.slides.length;
    presentation.slides.splice(at, 0, ...extra);
  }
  return { title: cleanTitle(data.title, input.fallbackTitle || presentation.slides[0].title), presentation };
}

export async function savePresentation(userId: string, input: { title: string; presentation: Presentation; projectId: string | null; taskId?: string | null; source: string }) {
  const deck = await prisma.deck.create({
    data: {
      userId,
      projectId: input.projectId,
      taskId: input.taskId ?? null,
      title: input.title,
      source: input.source,
      cards: { create: { question: PRESENTATION_CARD_QUESTION, answer: JSON.stringify(input.presentation) } },
    },
    select: { id: true },
  });
  const slug = await assignCaptureSlug(userId, deck.id, input.title).catch(() => null);
  return { id: deck.id, slug };
}

export async function listPresentations(userId: string, options: { projectId?: string | null; query?: string } = {}): Promise<CaptureSummary[]> {
  const query = options.query?.trim().slice(0, 100).toLowerCase();
  const decks = await prisma.deck.findMany({
    where: { userId, ...(options.projectId ? { projectId: options.projectId } : {}), ...isPresentation },
    orderBy: { createdAt: "desc" },
    take: query ? 200 : 50,
    select: { id: true, slug: true, title: true, source: true, createdAt: true, cards: presentationCard },
  });
  return decks.flatMap((deck) => {
    const presentation = parsePresentation(deck.cards[0]?.answer ?? "");
    // Searched here, not in the database, so a search never matches the stored field names.
    if (query && !`${deck.title}\n${presentation ? presentationText(presentation) : ""}`.toLowerCase().includes(query)) return [];
    const count = presentation?.slides.length ?? 0;
    const lead = presentation?.slides.flatMap((slide) => slideLines(slide)).join(" ").slice(0, 150) ?? "";
    return [{ id: deck.id, slug: deck.slug, title: deck.title, source: deck.source, createdAt: deck.createdAt.toISOString(), preview: `${count} slide${count === 1 ? "" : "s"}${lead ? ` · ${lead}` : ""}` }];
  }).slice(0, 50);
}

/** One of the user's presentations with its slides, or null. */
export async function getPresentation(userId: string, deckId: string) {
  const deck = await prisma.deck.findFirst({ where: { id: deckId, userId, ...isPresentation }, select: { id: true, title: true, projectId: true, cards: presentationCard } });
  const presentation = parsePresentation(deck?.cards[0]?.answer ?? "");
  return deck && presentation ? { id: deck.id, title: deck.title, projectId: deck.projectId, presentation } : null;
}

/** A presentation page address: its slug, or its id. Resolves for the owner only. */
export async function findPresentationByKey(userId: string, key: string) {
  const select = { id: true, slug: true, title: true, source: true, createdAt: true, cards: presentationCard };
  const deck =
    (await prisma.deck.findFirst({ where: { userId, slug: key, ...isPresentation }, select })) ??
    (await prisma.deck.findFirst({ where: { userId, id: key, ...isPresentation }, select }));
  const presentation = parsePresentation(deck?.cards[0]?.answer ?? "");
  if (!deck || !presentation) return null;
  const slug = deck.slug ?? (await assignCaptureSlug(userId, deck.id, deck.title));
  return { id: deck.id, slug, title: deck.title, source: deck.source, createdAt: deck.createdAt, presentation };
}

export async function updatePresentation(userId: string, deckId: string, input: { title?: string; presentation?: Presentation }) {
  const deck = await prisma.deck.findFirst({ where: { id: deckId, userId, ...isPresentation }, select: { id: true, title: true, slug: true, cards: presentationCard } });
  const card = deck?.cards[0];
  if (!deck || !card) return null;
  const title = input.title !== undefined ? cleanTitle(input.title, deck.title) : deck.title;
  const notes = input.presentation ? JSON.stringify(input.presentation) : card.answer;
  await prisma.$transaction([
    prisma.deck.update({ where: { id: deck.id }, data: { title } }),
    prisma.card.update({ where: { id: card.id }, data: { answer: notes } }),
  ]);
  // The address follows the title.
  const slug = title !== deck.title || !deck.slug ? await assignCaptureSlug(userId, deck.id, title) : deck.slug;
  return { title, notes, slug };
}

/** Only presentations can be deleted this way, never briefings or flashcards. */
export async function deletePresentation(userId: string, deckId: string) {
  const result = await prisma.deck.deleteMany({ where: { id: deckId, userId, ...isPresentation } });
  return result.count > 0;
}

const EDITOR_RULES = `You are Mate-E's presentation editor. You get a presentation as JSON and an instruction. Reply with JSON only, in one of two shapes:
1. When the instruction asks for a change: {"changed": true, "title": "<name of the presentation>", "theme": "<theme>", "slides": [<every slide>], "summary": "<one or two sentences on what you changed>"}
2. When it is a question or needs no edit: {"changed": false, "reply": "<a short, direct answer>"}

${SLIDE_FORMAT}
- "image": title, image (keep its number exactly as given), bullets (up to 4). Only for pictures already in the deck.
Themes: ocean (teal), indigo, midnight (dark), sand (warm).

Rules:
- Return ALL slides, not only the ones you changed. Change only what the instruction asks for and keep everything else word for word, including notes.
- Never invent facts, figures, quotes or dates; write a [placeholder] instead and say so in "summary".
- Asked for a chart or graph, use the numbers already in the deck. If there are none to chart, say so in "reply" instead of making them up.
- Plain text only. Write in the presentation's language.`;

/** Proposes an edit to a presentation. Nothing is saved; the page applies it with PATCH. */
export async function revisePresentation(input: { title: string; presentation: Presentation; instruction: string; history?: AssistantTurn[]; userId?: string | null; projectId?: string | null }): Promise<CaptureRevision> {
  const instruction = input.instruction.trim().slice(0, 2_000);
  if (!instruction) return { ok: false, error: "Tell Mate-E what to change.", status: 400 };

  // Pictures travel as numbers so the model can't mangle their addresses. Empty fields are left out.
  const images: SlideImage[] = [];
  const slides = input.presentation.slides.map((slide) => {
    const used = Object.entries(slide).filter(([, value]) => (Array.isArray(value) ? value.length : value));
    return Object.fromEntries(used.map(([key, value]) => (key === "image" ? [key, images.push(value as SlideImage)] : [key, value])));
  });
  const history = (Array.isArray(input.history) ? input.history : [])
    .filter((turn) => (turn?.role === "user" || turn?.role === "assistant") && typeof turn.content === "string" && turn.content.trim())
    .slice(-6)
    .map((turn) => ({ role: turn.role, content: turn.content.slice(0, 1_000) }));

  const result = await callLLMResult(
    [
      { role: "system", content: EDITOR_RULES },
      ...history,
      { role: "user", content: `Presentation:\n${JSON.stringify({ title: input.title, theme: input.presentation.theme, slides })}\n\nInstruction: ${instruction}` },
    ],
    12_000,
    0.3,
    { responseFormat: { type: "json_object" }, timeoutMs: 115_000, run: { feature: "presentation_assistant", userId: input.userId, projectId: input.projectId ?? null } },
  );
  if (!result.ok) return { ok: false, error: "Mate-E couldn't edit this right now. Try again in a moment.", status: 502 };
  const data = parseObject(result.content);
  if (!data) return { ok: false, error: "Mate-E's answer didn't come through. Try again.", status: 502 };
  const revised = data.changed === false ? null : normalizePresentation({ ...data, theme: typeof data.theme === "string" && data.theme in THEMES ? data.theme : input.presentation.theme }, images);
  if (!revised) {
    const reply = [data.reply, data.summary].find((value): value is string => typeof value === "string" && Boolean(value.trim()));
    return { ok: true, changed: false, reply: reply?.trim() || "I didn't find anything to change. Try describing the edit you want." };
  }
  return {
    ok: true,
    changed: true,
    title: cleanTitle(data.title, input.title),
    notes: JSON.stringify(revised),
    summary: typeof data.summary === "string" && data.summary.trim() ? data.summary.trim().slice(0, 600) : "Here's the revised presentation.",
  };
}
