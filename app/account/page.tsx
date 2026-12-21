import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import AiSurface from "@/components/AiSurface";
import AccountDataControls from "@/components/AccountDataControls";
import { prisma, safeUpsertUser } from "@/lib/db";
import { ROUTES } from "@/lib/routes";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const authResult = await auth().catch(() => null);
  const clerkUserId = authResult?.userId ?? null;
  if (!clerkUserId) redirect(`/?next=${encodeURIComponent(ROUTES.account)}`);

  const user = await safeUpsertUser(clerkUserId, { id: true, stripeSubscriptionId: true, stripeSubscriptionStatus: true }).catch(() => null);
  const counts = user
    ? await Promise.all([
        prisma.workspaceProject.count({ where: { userId: user.id, deletedAt: null } }),
        prisma.planTask.count({ where: { userId: user.id, deletedAt: null } }),
        prisma.projectMemory.count({ where: { userId: user.id, deletedAt: null } }),
        prisma.deck.count({ where: { userId: user.id } }),
      ]).catch(() => null)
    : null;
  const status = user?.stripeSubscriptionStatus ?? "";
  const hasSubscription = Boolean(user?.stripeSubscriptionId) && !["canceled", "incomplete_expired"].includes(status);

  return (
    <AiSurface>
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10">
      <section>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Account</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">Your data</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Download everything Mate-E keeps about you, or delete your account. To change what Mate-E remembers about a project,
          use the &ldquo;What Mate-E remembers&rdquo; panel on the <Link href={ROUTES.do} className="font-medium text-cyan-800 hover:underline">Do page</Link>.
          Plan and payment details are on <Link href={ROUTES.billing} className="font-medium text-cyan-800 hover:underline">Billing</Link>.
        </p>
      </section>
      <AccountDataControls
        counts={counts ? { projects: counts[0], tasks: counts[1], memories: counts[2], decks: counts[3] } : null}
        hasSubscription={hasSubscription}
      />
    </main>
    </AiSurface>
  );
}
