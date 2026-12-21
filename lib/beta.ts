import { createHash } from "node:crypto";
import type Stripe from "stripe";
import { prisma } from "@/lib/db";

/**
 * The beta program: people enter a beta code, or ask to join and the owner approves them (from the
 * email about the request, or on /admin/beta). An approved tester can start one card-free 30-day Premium trial.
 * Stripe ends the trial by itself unless the tester adds a card.
 */

/** Turn on once the trial has been checked in Stripe's sandbox. BETA_PROGRAM=on opens it for one environment. */
const BETA_LIVE = true;

export const BETA_TRIAL_DAYS = 30;

export function betaOpen() {
  return BETA_LIVE || process.env.BETA_PROGRAM === "on";
}

/** The owner's address as a SHA-256, because this repository is public. */
const OWNER_EMAIL_HASH = "6f54b26c212afcc738c24f81380285a8d04dc580523541bb28be9be3f0063fa6";

/**
 * The Stripe promotion code that makes someone a beta tester (its ID, not the code people type).
 * Other active codes made from the same coupon work too, so new ones need no code change.
 */
const BETA_PROMOTION_ID = "promo_1Up5dXFqfIdVyPBDUEgew7kF";

function emailHash(email: string) {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

export function isOwnerEmail(email: string) {
  return emailHash(email) === OWNER_EMAIL_HASH;
}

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
    return (await verifiedEmails(clerkUserId)).some(isOwnerEmail);
  } catch {
    return false;
  }
}

/** none: can ask to join. used: has had Premium before, so there is no free month to give. */
export type BetaState = "closed" | "none" | "pending" | "approved" | "used";

export async function betaStateFor(user: { userId: string; clerkUserId: string; subscriptionStatus: string | null }): Promise<BetaState> {
  if (!betaOpen()) return "closed";
  if (user.subscriptionStatus) return "used";
  const emails = await verifiedEmails(user.clerkUserId);
  const [account, record, rows] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.userId }, select: { betaTrialUsed: true } }),
    prisma.betaTrialRecord.findFirst({ where: { emailHash: { in: emails.map(emailHash) } } }),
    prisma.betaTester.findMany({ where: { OR: [{ userId: user.userId }, { email: { in: emails } }] } }),
  ]);
  if (account?.betaTrialUsed || record || rows.some((row) => row.startedAt)) return "used";
  if (rows.some((row) => row.approvedAt)) return "approved";
  return rows.length ? "pending" : "none";
}

/** Returns null when the account has no verified email to approve. */
export async function requestBeta(user: { userId: string; clerkUserId: string }) {
  const [email] = await verifiedEmails(user.clerkUserId);
  if (!email) return null;
  return prisma.betaTester.upsert({ where: { email }, create: { email, userId: user.userId }, update: { userId: user.userId }, select: { id: true, email: true } });
}

/**
 * Approves an account that enters a beta code. The code only opens the trial: its discount isn't
 * applied, because the 30 days are already free. Stripe therefore doesn't count these uses, so a
 * limit set on the code is checked against our own records.
 */
export async function redeemBetaCode(stripe: Stripe, user: { userId: string; clerkUserId: string }, input: unknown): Promise<"approved" | "invalid" | "full" | "unverified"> {
  const typed = String(input ?? "").trim();
  if (!/^[A-Za-z0-9-]{1,100}$/.test(typed)) return "invalid";
  const [found, program] = await Promise.all([
    stripe.promotionCodes.list({ code: typed, active: true, limit: 1 }),
    stripe.promotionCodes.retrieve(BETA_PROMOTION_ID),
  ]);
  const promotion = found.data[0];
  if (!promotion || (promotion.id !== program.id && (!couponId(promotion) || couponId(promotion) !== couponId(program)))) return "invalid";

  const [email] = await verifiedEmails(user.clerkUserId);
  if (!email) return "unverified";
  if (promotion.max_redemptions !== null) {
    const used = await prisma.betaTester.count({ where: { promoCode: promotion.code, email: { not: email } } });
    if (used + promotion.times_redeemed >= promotion.max_redemptions) return "full";
  }
  const approval = { userId: user.userId, approvedAt: new Date(), promoCode: promotion.code };
  await prisma.betaTester.upsert({ where: { email }, create: { email, ...approval }, update: approval });
  return "approved";
}

function couponId(promotion: Stripe.PromotionCode) {
  const coupon = promotion.promotion.coupon;
  return typeof coupon === "string" ? coupon : coupon?.id ?? null;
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

/**
 * Records a beta trial from Stripe's own dates: when it started, when it expires, and permanently that it
 * was used. Runs on every message about the subscription, so a lost or repeated one does no harm.
 * An error is passed on, which makes Stripe send the message again.
 */
export async function syncBetaTrial(subscription: Stripe.Subscription, checkoutUserId?: string | null) {
  const userId = checkoutUserId ?? (subscription.metadata?.beta === "yes" ? subscription.metadata.userId : null);
  if (!userId || !subscription.trial_end) return;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { clerkUserId: true, betaTrialUsed: true, betaTrialExpiresAt: true } });
  if (!user) return;
  const expiresAt = new Date(subscription.trial_end * 1000);
  if (user.betaTrialUsed && user.betaTrialExpiresAt?.getTime() === expiresAt.getTime()) return;
  const startedAt = subscription.trial_start ? new Date(subscription.trial_start * 1000) : new Date();

  if (!user.betaTrialUsed) {
    const emails = await verifiedEmails(user.clerkUserId);
    await prisma.betaTrialRecord.createMany({ data: emails.map((email) => ({ emailHash: emailHash(email), usedAt: startedAt })), skipDuplicates: true });
    await prisma.betaTester.updateMany({ where: { startedAt: null, OR: [{ userId }, { email: { in: emails } }] }, data: { startedAt, userId } });
  }
  await prisma.user.update({ where: { id: userId }, data: { betaTrialUsed: true, betaTrialStartedAt: startedAt, betaTrialExpiresAt: expiresAt } });
}
