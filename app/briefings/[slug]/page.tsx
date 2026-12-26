export const dynamic = "force-dynamic";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { findCaptureByKey } from "@/lib/captures";
import { captureHref } from "@/lib/routes";
import AiSurface from "@/components/AiSurface";
import CaptureViewClient from "@/components/CaptureViewClient";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Capture briefing · Mate-E" };

/** A saved capture briefing at /briefings/<slug>. Old id addresses redirect to the slug. */
export default async function BriefingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug: rawKey } = await params;
  const key = decodeURIComponent(rawKey);
  let initialBriefing: { notes: string; title: string; source: string; deckId: string; slug: string; createdAt: string; kind: string | null; made: string[] } | null = null;

  const { userId: clerkUserId } = await auth();
  if (clerkUserId && key) {
    const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } });
    const capture = user ? await findCaptureByKey(user.id, key) : null;
    if (capture) {
      if (capture.slug !== key) redirect(captureHref(capture.id, capture.slug));
      initialBriefing = {
        notes: capture.notes,
        title: capture.title,
        source: capture.source || "unknown",
        deckId: capture.id,
        slug: capture.slug,
        createdAt: capture.createdAt.toISOString(),
        kind: capture.kind,
        made: capture.made,
      };
    }
  }

  return <AiSurface><CaptureViewClient initialBriefing={initialBriefing} /></AiSurface>;
}
