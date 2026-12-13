import { prisma } from "@/lib/db";

/**
 * Captures (the "project briefings" made on the Capture tab) are stored as a Deck with a
 * single marker card whose answer holds the briefing markdown.
 */
export const WORKSPACE_BRIEFING_CARD_QUESTION = "__WORKSPACE_BRIEFING__";

export type CaptureSummary = { id: string; title: string; source: string | null; createdAt: string; preview: string };

function preview(markdown: string) {
  return markdown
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
