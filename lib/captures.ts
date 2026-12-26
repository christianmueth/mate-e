import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { notesToPlainText } from "@/lib/captureContent";

/**
 * Captures (the "project briefings" made on the Capture tab) are stored as a Deck with a
 * single marker card whose answer holds the briefing markdown.
 */
export const WORKSPACE_BRIEFING_CARD_QUESTION = "__WORKSPACE_BRIEFING__";

export type CaptureSummary = { id: string; slug: string | null; title: string; source: string | null; createdAt: string; preview: string };

const MAX_SLUG = 60;

/** "Q4 Launch Plan!" -> "q4-launch-plan". Accents are dropped; empty titles give "briefing". */
export function slugify(title: string) {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG)
    .replace(/-+$/g, "");
  return slug || "briefing";
}

/**
 * Give a capture a readable slug from its title, unique among the user's captures
 * ("plan", "plan-2", ...). Returns the slug. Keeps the current one when it already matches.
 */
export async function assignCaptureSlug(userId: string, deckId: string, title: string): Promise<string> {
  const base = slugify(title);
  for (let attempt = 0; attempt < 5; attempt++) {
    const taken = new Set(
      (await prisma.deck.findMany({
        where: { userId, slug: { startsWith: base }, NOT: { id: deckId } },
        select: { slug: true },
      })).map((deck) => deck.slug)
    );
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base.slice(0, MAX_SLUG - String(n).length - 1)}-${n}`;
    try {
      await prisma.deck.update({ where: { id: deckId }, data: { slug } });
      return slug;
    } catch (error) {
      // Another capture took this slug at the same moment: try again.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      throw error;
    }
  }
  return deckId;
}

function preview(markdown: string) {
  return notesToPlainText(markdown)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`>#-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}

export async function listCaptures(userId: string, options: { projectId?: string | null; query?: string; take?: number } = {}): Promise<CaptureSummary[]> {
  const query = options.query?.trim().slice(0, 100);
  const decks = await prisma.deck.findMany({
    where: {
      userId,
      ...(options.projectId ? { projectId: options.projectId } : {}),
      cards: { some: { question: WORKSPACE_BRIEFING_CARD_QUESTION } },
      ...(query
        ? {
            OR: [
              { title: { contains: query, mode: "insensitive" as const } },
              { cards: { some: { question: WORKSPACE_BRIEFING_CARD_QUESTION, answer: { contains: query, mode: "insensitive" as const } } } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(options.take ?? 50, 1), 100),
    select: {
      id: true,
      slug: true,
      title: true,
      source: true,
      createdAt: true,
      cards: { where: { question: WORKSPACE_BRIEFING_CARD_QUESTION }, take: 1, select: { answer: true } },
    },
  });
  return decks.map((deck) => ({
    id: deck.id,
    slug: deck.slug,
    title: deck.title,
    source: deck.source,
    createdAt: deck.createdAt.toISOString(),
    preview: preview(deck.cards[0]?.answer ?? ""),
  }));
}

/** Deletes a capture. Only briefing decks can be deleted this way, never flashcard decks. */
export async function deleteCapture(userId: string, deckId: string) {
  const result = await prisma.deck.deleteMany({
    where: { id: deckId, userId, cards: { some: { question: WORKSPACE_BRIEFING_CARD_QUESTION } } },
  });
  return result.count > 0;
}

export const MAX_CAPTURE_TITLE = 160;
export const MAX_CAPTURE_NOTES = 100_000;

/**
 * Edits a saved capture's title and/or briefing text. Only briefing decks, only the
 * user's own. Returns the saved values, or null when there is no such capture.
 */
export async function updateCapture(userId: string, deckId: string, input: { title?: string; notes?: string }) {
  const deck = await prisma.deck.findFirst({
    where: { id: deckId, userId, cards: { some: { question: WORKSPACE_BRIEFING_CARD_QUESTION } } },
    select: { id: true, title: true, slug: true, cards: { where: { question: WORKSPACE_BRIEFING_CARD_QUESTION }, orderBy: { createdAt: "asc" }, take: 1, select: { id: true, answer: true } } },
  });
  const card = deck?.cards[0];
  if (!deck || !card) return null;
  const title = input.title !== undefined ? input.title.replace(/\s+/g, " ").trim().slice(0, MAX_CAPTURE_TITLE) || deck.title : deck.title;
  // Rich-editor HTML is sanitized in the browser before saving and again every time it is
  // shown (captures are only ever shown to their owner).
  const notes = input.notes !== undefined ? input.notes.slice(0, MAX_CAPTURE_NOTES) : card.answer;
  const renamed = title !== deck.title;
  const previousSlug = deck.slug;
  await prisma.$transaction([
    prisma.deck.update({ where: { id: deck.id }, data: { title } }),
    prisma.card.update({ where: { id: card.id }, data: { answer: notes } }),
  ]);
  // The address follows the title.
  const slug = renamed || !previousSlug ? await assignCaptureSlug(userId, deck.id, title) : previousSlug;
  return { title, notes, slug };
}

/** One of the user's captures with its full text, or null. */
export async function getCapture(userId: string, deckId: string) {
  const deck = await prisma.deck.findFirst({
    where: { id: deckId, userId, cards: { some: { question: WORKSPACE_BRIEFING_CARD_QUESTION } } },
    select: { id: true, title: true, projectId: true, cards: { where: { question: WORKSPACE_BRIEFING_CARD_QUESTION }, orderBy: { createdAt: "asc" }, take: 1, select: { answer: true } } },
  });
  const card = deck?.cards[0];
  if (!deck || !card) return null;
  return { id: deck.id, title: deck.title, projectId: deck.projectId, notes: card.answer };
}

/**
 * A briefing page address: its slug, or (old links) its id. Resolves for the owner only and
 * returns the slug to show, assigning one to captures made before slugs existed.
 */
export async function findCaptureByKey(userId: string, key: string) {
  const select = {
    id: true,
    slug: true,
    title: true,
    source: true,
    kind: true,
    made: true,
    createdAt: true,
    cards: { orderBy: { createdAt: "asc" as const }, take: 1, select: { question: true, answer: true } },
  };
  const deck =
    (await prisma.deck.findFirst({ where: { userId, slug: key }, select })) ??
    (await prisma.deck.findFirst({ where: { userId, id: key }, select }));
  const card = deck?.cards[0];
  if (!deck || card?.question !== WORKSPACE_BRIEFING_CARD_QUESTION) return null;
  const slug = deck.slug ?? (await assignCaptureSlug(userId, deck.id, deck.title));
  return { id: deck.id, slug, title: deck.title, source: deck.source, kind: deck.kind, made: deck.made, createdAt: deck.createdAt, notes: card.answer };
}
