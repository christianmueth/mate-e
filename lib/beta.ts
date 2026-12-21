import { createHash } from "node:crypto";
import type Stripe from "stripe";
import { prisma } from "@/lib/db";

/**
 * The beta program: people ask to join (or the owner adds their email), the owner approves
 * them on /admin/beta, and an approved tester can start one card-free 30-day Premium trial.
 * Stripe ends the trial by itself unless the tester adds a card.
 */

/** Turn on once the trial has been checked in Stripe's sandbox. BETA_PROGRAM=on opens it for one environment. */
const BETA_LIVE = false;

export const BETA_TRIAL_DAYS = 30;

export function betaOpen() {
  return BETA_LIVE || process.env.BETA_PROGRAM === "on";
}

/** The owner's address as a SHA-256, because this repository is public. */
const OWNER_EMAIL_HASH = "6f54b26c212afcc738c24f81380285a8d04dc580523541bb28be9be3f0063fa6";

export function normalizeEmail(value: unknown) {
  const email = String(value ?? "").trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(email) ? email : null;
}

/** Verified addresses only, primary first, so nobody gets in by typing someone else's email. */
export async function verifiedEmails(clerkUserId: string): Promise<string[]> {
  const { clerkClient } = await import("@clerk/nextjs/server");
  const user = await (await clerkClient()).users.getUser(clerkUserId);
  return user.emailAddresses
    .filter((address) => address.verification?.status === "verified")
    .sort((a, b) => Number(b.id === user.primaryEmailAddressId) - Number(a.id === user.primaryEmailAddressId))
    .map((address) => address.emailAddress.trim().toLowerCase());
}

/** Who may approve testers: the owner, and the team's own accounts. */
export async function canManageBeta(clerkUserId: string | null | undefined) {
  if (!clerkUserId) return false;
  try {
    const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { isInternal: true } });
    if (user?.isInternal) return true;
    return (await verifiedEmails(clerkUserId)).some((email) => createHash("sha256").update(email).digest("hex") === OWNER_EMAIL_HASH);
  } catch {
    return false;
  }
}

/** none: can ask to join. used: has had Premium before, so there is no free month to give. */
export type BetaState = "closed" | "none" | "pending" | "approved" | "used";

export async function betaStateFor(user: { userId: string; clerkUserId: string; subscriptionStatus: string | null }): Promise<BetaState> {
  if (!betaOpen()) return "closed";
  if (user.subscriptionStatus) return "used";
  const rows = await prisma.betaTester.findMany({ where: { OR: [{ userId: user.userId }, { email: { in: await verifiedEmails(user.clerkUserId) } }] } });
  if (rows.some((row) => row.startedAt)) return "used";
  if (rows.some((row) => row.approvedAt)) return "approved";
  return rows.length ? "pending" : "none";
}

/** Returns false when the account has no verified email to approve. */
export async function requestBeta(user: { userId: string; clerkUserId: string }) {
  const [email] = await verifiedEmails(user.clerkUserId);
  if (!email) return false;
  await prisma.betaTester.upsert({ where: { email }, create: { email, userId: user.userId }, update: { userId: user.userId } });
  return true;
}

/** The parts of a Stripe Checkout session that make it a card-free trial that ends by itself. */
export function betaCheckoutOptions() {
  return {
    payment_method_collection: "if_required",
    subscription_data: {
      trial_period_days: BETA_TRIAL_DAYS,
      trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
    },
  } satisfies Partial<Stripe.Checkout.SessionCreateParams>;
}

/** Stripe is the record of whether someone has subscribed before, even if a webhook was missed. */
export async function hasSubscribedBefore(stripe: Stripe, customerId: string) {
  return (await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 1 })).data.length > 0;
}

/** Called when a trial begins (from the Stripe webhook), so it can't be used twice. */
export async function markBetaStarted(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { clerkUserId: true } });
  if (!user) return;
  const emails = await verifiedEmails(user.clerkUserId).catch(() => [] as string[]);
  await prisma.betaTester.updateMany({ where: { startedAt: null, OR: [{ userId }, { email: { in: emails } }] }, data: { startedAt: new Date(), userId } });
}
