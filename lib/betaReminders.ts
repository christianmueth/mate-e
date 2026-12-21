import { prisma } from "@/lib/db";
import { emailAddressFor, sendEmail } from "@/lib/email";
import { PREMIUM_PRICE_USD, SITE_URL } from "@/lib/site";
import { getStripe } from "@/lib/stripe";

/** The reminder goes out this long before a trial ends: day 27 of 30, when Stripe sends its own notice. */
const REMIND_BEFORE_MS = 3 * 86_400_000;

type After = "ends" | "continues" | "unknown";

/** What happens when the trial ends: Premium continues only if there is a card and it isn't set to cancel. */
async function afterTrial(subscriptionId: string | null): Promise<After | "over"> {
  if (!subscriptionId) return "unknown";
  try {
    const subscription = await getStripe().subscriptions.retrieve(subscriptionId, { expand: ["customer"] });
    if (subscription.status !== "trialing") return "over";
    if (subscription.cancel_at_period_end || subscription.cancel_at) return "ends";
    const customer = subscription.customer;
    const customerCard = typeof customer === "object" && !customer.deleted ? customer.invoice_settings?.default_payment_method || customer.default_source : null;
    return subscription.default_payment_method || subscription.default_source || customerCard ? "continues" : "ends";
  } catch (error) {
    console.error("[BetaReminder] Stripe lookup failed:", error instanceof Error ? error.message : error);
    return "unknown";
  }
}

const NEXT: Record<After, string> = {
  ends: `<p>After that you go back to the free plan, and you won't be charged. To keep Premium for $${PREMIUM_PRICE_USD} a month, add a card before then.</p>`,
  continues: `<p>You've added a card, so Premium continues after that at $${PREMIUM_PRICE_USD} a month. If you don't want that, cancel before then and you won't be charged.</p>`,
  unknown: `<p>If you haven't added a card, you go back to the free plan after that and won't be charged. If you have, Premium continues at $${PREMIUM_PRICE_USD} a month unless you cancel before then.</p>`,
};

/** Emails one tester that their trial is ending. Sent once, whichever of Stripe's notice and the hourly check comes first. */
export async function remindTrialEnding(userId: string, now = new Date()): Promise<"sent" | "skipped" | "failed"> {
  const claimed = await prisma.user.updateMany({
    where: { id: userId, betaTrialUsed: true, betaTrialReminderAt: null, stripeSubscriptionStatus: "trialing", betaTrialExpiresAt: { gt: now } },
    data: { betaTrialReminderAt: now },
  });
  if (!claimed.count) return "skipped";

  let reason = "No email address found.";
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { clerkUserId: true, stripeSubscriptionId: true, betaTrialExpiresAt: true } });
    const next = await afterTrial(user?.stripeSubscriptionId ?? null);
    if (next === "over") return "skipped";
    const to = user ? await emailAddressFor(user.clerkUserId) : null;
    if (to && user?.betaTrialExpiresAt) {
      const date = user.betaTrialExpiresAt.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
      const result = await sendEmail({
        to,
        subject: `Your Mate-E Premium trial ends on ${date}`,
        html: `<p>Hi,</p><p>Thanks for testing Mate-E. Your free Premium trial ends on <strong>${date}</strong>.</p>${NEXT[next]}<p>Your projects, tasks and documents stay in your account either way.</p><p><a href="${SITE_URL}/billing">Open Billing</a></p><p>I'd also love to hear what worked and what didn't.</p><p>Christian, Mate-E</p>`,
      });
      if (result.ok) return "sent";
      reason = result.reason;
    }
  } catch (error) {
    reason = error instanceof Error ? error.message : "Unknown error.";
  }
  console.error("[BetaReminder] not sent:", reason);
  // Give it back so the next hourly check tries again.
  await prisma.user.updateMany({ where: { id: userId }, data: { betaTrialReminderAt: null } });
  return "failed";
}

/** The hourly check, in case Stripe's notice was missed or an email failed. */
export async function remindDueTrials(now = new Date()) {
  const due = await prisma.user.findMany({
    where: { betaTrialUsed: true, betaTrialReminderAt: null, stripeSubscriptionStatus: "trialing", betaTrialExpiresAt: { gt: now, lte: new Date(now.getTime() + REMIND_BEFORE_MS) } },
    select: { id: true },
    orderBy: { betaTrialExpiresAt: "asc" },
    take: 50,
  });
  let sent = 0;
  for (const { id } of due) if ((await remindTrialEnding(id, now)) === "sent") sent += 1;
  return { due: due.length, sent };
}
