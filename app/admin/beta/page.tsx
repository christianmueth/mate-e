import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import AiSurface from "@/components/AiSurface";
import BetaTesterList from "@/components/BetaTesterList";
import { betaOpen, canManageBeta } from "@/lib/beta";
import { ownerEmail } from "@/lib/betaEmails";
import { prisma } from "@/lib/db";
import { emailAddressFor } from "@/lib/email";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Beta testers", robots: { index: false, follow: false } };

/** Owner only: approve the people who may start a free 30-day trial. */
export default async function BetaTestersPage() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) redirect("/sign-in");
  if (!(await canManageBeta(clerkUserId))) return <WrongAccount email={await emailAddressFor(clerkUserId)} />;
  const [rows, notified] = await Promise.all([prisma.betaTester.findMany({ orderBy: { createdAt: "desc" }, take: 500 }), ownerEmail().catch(() => null)]);

  return (
    <AiSurface>
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 sm:px-6">
        <header>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Only you can see this</p>
          <h1 className="ai-title mt-2 w-fit pb-1 text-3xl font-semibold tracking-tight">Beta testers</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">Approved people can start 30 days of Premium from the Billing page, without a card. Anyone with a beta code is approved as soon as they enter it.</p>
          <p className="mt-1 break-words text-sm leading-6 text-slate-600">{notified ? `New requests are emailed to ${notified}.` : "New requests can't be emailed to you right now, so check this page."}</p>
        </header>
        <BetaTesterList
          open={betaOpen()}
          initial={rows.map((row) => ({ email: row.email, asked: row.createdAt.toISOString(), status: row.startedAt ? "started" : row.approvedAt ? "approved" : "pending", code: row.promoCode }))}
        />
      </main>
    </AiSurface>
  );
}

/** A blank 404 left the owner guessing when they were signed in with another address. */
function WrongAccount({ email }: { email: string | null }) {
  return (
    <AiSurface>
      <main className="mx-auto w-full max-w-xl px-4 py-16 text-center sm:px-6">
        <h1 className="ai-title mx-auto w-fit pb-1 text-3xl font-semibold tracking-tight">Use the owner&rsquo;s account</h1>
        <p className="mt-3 break-words text-sm leading-6 text-slate-700">
          {email ? `You're signed in as ${email}. ` : ""}Beta testers can only be managed from the Mate-E owner&rsquo;s account. Sign out, then sign in with that email address.
        </p>
        <Link href="/billing" className="mt-6 inline-block text-sm font-medium text-teal-700 underline underline-offset-4">Go to Billing</Link>
      </main>
    </AiSurface>
  );
}
