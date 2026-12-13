import { prisma } from "@/lib/db";
import { notesToPlainText } from "@/lib/captureContent";

/**
 * Captures (the "project briefings" made on the Capture tab) are stored as a Deck with a
 * single marker card whose answer holds the briefing markdown.
 */
export const WORKSPACE_BRIEFING_CARD_QUESTION = "__WORKSPACE_BRIEFING__";

export type CaptureSummary = { id: string; title: string; source: string | null; createdAt: string; preview: string };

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
      title: true,
      source: true,
      createdAt: true,
      cards: { where: { question: WORKSPACE_BRIEFING_CARD_QUESTION }, take: 1, select: { answer: true } },
    },
  });
  return decks.map((deck) => ({
    id: deck.id,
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
    select: { id: true, title: true, cards: { where: { question: WORKSPACE_BRIEFING_CARD_QUESTION }, orderBy: { createdAt: "asc" }, take: 1, select: { id: true, answer: true } } },
  });
  const card = deck?.cards[0];
  if (!deck || !card) return null;
  const title = input.title !== undefined ? input.title.replace(/\s+/g, " ").trim().slice(0, MAX_CAPTURE_TITLE) || deck.title : deck.title;
  // Rich-editor HTML is sanitized in the browser before saving and again every time it is
  // shown (captures are only ever shown to their owner).
  const notes = input.notes !== undefined ? input.notes.slice(0, MAX_CAPTURE_NOTES) : card.answer;
  await prisma.$transaction([
    prisma.deck.update({ where: { id: deck.id }, data: { title } }),
    prisma.card.update({ where: { id: card.id }, data: { answer: notes } }),
  ]);
  return { title, notes };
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
