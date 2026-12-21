import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { notFound, redirect } from "next/navigation";
import AiSurface from "@/components/AiSurface";
import BetaTesterList from "@/components/BetaTesterList";
import { betaOpen, canManageBeta } from "@/lib/beta";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Beta testers", robots: { index: false, follow: false } };

/** Owner only: approve the people who may start a free 30-day trial. */
export default async function BetaTestersPage() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) redirect("/sign-in");
  if (!(await canManageBeta(clerkUserId))) notFound();
  const rows = await prisma.betaTester.findMany({ orderBy: { createdAt: "desc" }, take: 500 });

  return (
    <AiSurface>
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 sm:px-6">
        <header>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Only you can see this</p>
          <h1 className="ai-title mt-2 w-fit pb-1 text-3xl font-semibold tracking-tight">Beta testers</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">Approved people can start 30 days of Premium from the Billing page, without a card.</p>
        </header>
        <BetaTesterList
          open={betaOpen()}
          initial={rows.map((row) => ({ email: row.email, asked: row.createdAt.toISOString(), status: row.startedAt ? "started" : row.approvedAt ? "approved" : "pending" }))}
        />
      </main>
    </AiSurface>
  );
}
