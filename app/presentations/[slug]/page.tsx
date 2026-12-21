export const dynamic = "force-dynamic";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import AiSurface from "@/components/AiSurface";
import PresentationViewClient from "@/components/PresentationViewClient";
import { prisma } from "@/lib/db";
import { findPresentationByKey } from "@/lib/presentations";
import { presentationHref } from "@/lib/routes";

export const metadata: Metadata = { title: "Capture presentation · Mate-E" };

/** A saved capture presentation at /presentations/<slug>. Id addresses redirect to the slug. */
export default async function PresentationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug: rawKey } = await params;
  const key = decodeURIComponent(rawKey);
  const { userId: clerkUserId } = await auth();
  const user = clerkUserId ? await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } }) : null;
  const item = user && key ? await findPresentationByKey(user.id, key) : null;
  if (!item) redirect("/capture?make=presentation");
  if (item.slug !== key) redirect(presentationHref(item.id, item.slug));

  return (
    <AiSurface>
      <PresentationViewClient initial={{ id: item.id, slug: item.slug, title: item.title, source: item.source, createdAt: item.createdAt.toISOString(), presentation: item.presentation }} />
    </AiSurface>
  );
}
