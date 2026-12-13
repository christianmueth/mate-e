export const dynamic = "force-dynamic";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";
import { WORKSPACE_BRIEFING_CARD_QUESTION } from "@/lib/captures";
import CaptureViewClient from "@/components/CaptureViewClient";

export default async function CaptureViewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: deckId } = await params;
  let initialBriefing: { notes: string; title: string; source: string; deckId: string; createdAt: string } | null = null;

  if (deckId) {
    const { userId } = await auth();
    if (userId) {
      const deck = await prisma.deck.findFirst({
        where: { id: deckId, user: { clerkUserId: userId } },
        select: {
          id: true,
          title: true,
          source: true,
          createdAt: true,
          cards: {
            orderBy: { createdAt: "asc" },
            take: 1,
            select: { question: true, answer: true },
          },
        },
      });

      const savedBriefing = deck?.cards[0];
      if (deck && savedBriefing?.question === WORKSPACE_BRIEFING_CARD_QUESTION) {
        initialBriefing = {
          notes: savedBriefing.answer,
          title: deck.title,
          source: deck.source || "unknown",
          deckId: deck.id,
          createdAt: deck.createdAt.toISOString(),
        };
      }
    }
  }

  return <CaptureViewClient initialBriefing={initialBriefing} />;
}
