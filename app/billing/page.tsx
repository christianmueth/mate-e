import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { auth } from "@clerk/nextjs/server";
import AiSurface from "@/components/AiSurface";
import BetaProgramCard from "@/components/BetaProgramCard";
import BillingActions from "@/components/BillingActions";
import FaqSection, { type FaqItem } from "@/components/FaqSection";
import HomeClerkAuthControls from "@/components/HomeClerkAuthControls";
import { LegalLinks } from "@/components/LegalPage";
import { betaOpen, betaStateFor, canManageBeta } from "@/lib/beta";
import { storedPremium } from "@/lib/billing";
import { getUserBillingState } from "@/lib/db";
import { getPremiumDisplayPrices, isAnnualBillingConfigured, isStripeCheckoutConfigured, type DisplayPrice } from "@/lib/stripe";
import { entitlementsFor, getPlans, remainingAi, type PlanDefinition } from "@/lib/entitlements";
import { PREMIUM_PRICE_USD } from "@/lib/site";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: "Pricing and Plans | Mate-E" },
  description: `Mate-E is free to start. Premium is $${PREMIUM_PRICE_USD} a month for unlimited projects, Google Calendar sync, Gmail follow-ups and daily briefings.`,
  alternates: { canonical: "/billing" },
};

const PAGE_LAYOUT =
  "min-h-[calc(100vh-64px)] px-4 py-10 sm:px-6 sm:py-14";
const CARD = "ai-card rounded-[2rem] border border-teal-100 bg-white shadow-sm";

type BillingPageSearchParams = Promise<{
  checkout?: string | string[];
}>;

export default async function BillingPage({
  searchParams,
}: {
  searchParams: BillingPageSearchParams;
}) {
  const authResult = await auth().catch(() => null);
  const clerkUserId = authResult?.userId ?? null;
  if (!clerkUserId) {
    // Visitors (e.g. from the About page's "See plans") see the plans; choosing one needs an account.
    return <PublicPlans />;
  }

  const resolvedSearchParams = await searchParams;
  const checkoutState = pickSearchParam(resolvedSearchParams.checkout);
  const billingState = await getUserBillingState(clerkUserId).catch((error) => {
    console.error("[BillingPage] Failed to load billing state:", error);
    return {
      userId: null,
      plan: null,
      stripeCustomerId: null,
      stripeSubscriptionStatus: null,
      stripeCurrentPeriodEnd: null,
      billingColumnsReady: false,
      detail: "Billing state is temporarily unavailable.",
    };
  });
  const checkoutConfigured = isStripeCheckoutConfigured();
  const portalConfigured = Boolean(String(process.env.STRIPE_SECRET_KEY || "").trim());

  const isPremium = storedPremium(billingState);
  const trialing = isPremium && billingState.stripeSubscriptionStatus === "trialing";
  const [plans, prices, entitlements, allowance, betaState, managesBeta] = await Promise.all([
    getPlans(),
    getPremiumDisplayPrices(),
    billingState.userId ? entitlementsFor(billingState.userId).catch(() => null) : Promise.resolve(null),
    billingState.userId ? remainingAi(billingState.userId).catch(() => null) : Promise.resolve(null),
    billingState.userId && betaOpen()
      ? betaStateFor({ userId: billingState.userId, clerkUserId, subscriptionStatus: billingState.stripeSubscriptionStatus }).catch(() => "closed" as const)
      : Promise.resolve("closed" as const),
    canManageBeta(clerkUserId),
  ]);
  const annualConfigured = isAnnualBillingConfigured() && Boolean(prices.year);
  const priceLabels = { month: prices.month ? formatPrice(prices.month) : undefined, year: prices.year ? formatPrice(prices.year) : undefined };
  const annualSavings = prices.month && prices.year ? savingsLabel(prices.month, prices.year) : null;
  // Team accounts get Premium features without a subscription.
  const internalAccess = Boolean(entitlements?.internal && !isPremium);
  // Complimentary accounts too, and they are shown as Premium with nothing to pay.
  const complimentary = Boolean(entitlements?.complimentary && !isPremium);
  const onPremium = isPremium || complimentary;
  const showBeta = !onPremium && !internalAccess && betaState !== "closed" && betaState !== "used" ? betaState : null;
  const banner = buildBanner(checkoutState, isPremium);
  const billingReady = billingState.billingColumnsReady;
  const premiumAmount = prices.month ? formatAmount(prices.month) : `$${PREMIUM_PRICE_USD}`;
  // A Stripe customer is created as soon as someone opens checkout, even if they never pay,
  // so only a subscription status (active, canceled, past due…) means there is something to manage.
  const hasSubscriptionHistory = Boolean(billingState.stripeCustomerId && billingState.stripeSubscriptionStatus);

  return (
    <AiSurface>
    <main className={PAGE_LAYOUT}>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
        <PageHeading
          eyebrow="Plans & billing"
          title={onPremium ? "You're on Mate-E Premium" : "Upgrade your AI assistant for work"}
          subtitle={complimentary ? "Your account includes every Premium feature at no charge." : trialing ? "Your free trial is on. Every Premium feature is unlocked." : isPremium ? "Thanks for supporting Mate-E. Manage your subscription below." : `Free to start. Premium is ${premiumAmount} a month, and you can cancel any time.`}
        />

        {banner ? (
          <p
            role="status"
            className={`mx-auto w-full max-w-3xl rounded-2xl px-5 py-4 text-center text-sm ${banner.tone === "success" ? "border border-emerald-200 bg-emerald-50 text-emerald-900" : "border border-amber-200 bg-amber-50 text-amber-900"}`}
          >
            {banner.message}
          </p>
        ) : null}

        <section aria-labelledby="your-plan" className={`${CARD} mx-auto w-full max-w-3xl p-6 sm:p-8`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Your plan</p>
              <h2 id="your-plan" className="mt-1 text-2xl font-semibold tracking-tight text-teal-950">
                {onPremium ? "Premium" : internalAccess ? "Free · team account with Premium features" : "Free"}
              </h2>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-medium ${onPremium ? "bg-teal-600 text-white" : "bg-slate-100 text-slate-700"}`}>
              {complimentary ? "Complimentary" : statusLabel(billingState.stripeSubscriptionStatus, isPremium, billingReady)}
            </span>
          </div>

          <dl className="mt-6 grid gap-5 text-sm sm:grid-cols-2">
            {allowance ? (
              <div>
                <dt className="text-slate-500">AI requests today</dt>
                <dd className="mt-1 font-medium text-slate-950">
                  {allowance.used} of {allowance.limit} used
                </dd>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-teal-50" aria-hidden="true">
                  <div className="h-full rounded-full bg-teal-500" style={{ width: `${Math.min(100, Math.round((allowance.used / Math.max(1, allowance.limit)) * 100))}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-slate-500">Resets at midnight UTC.</p>
              </div>
            ) : null}
            <div>
              <dt className="text-slate-500">{trialing ? "Trial ends on" : isPremium ? "Renews or ends on" : "Billing"}</dt>
              <dd className="mt-1 font-medium text-slate-950">{isPremium ? formatPeriodEnd(billingState.stripeCurrentPeriodEnd) : complimentary ? "No charge" : "No subscription"}</dd>
            </div>
          </dl>

          {!billingReady ? (
            <p className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Billing is temporarily unavailable. Upgrading and managing your subscription will be back shortly.
            </p>
          ) : null}

          <div className="mt-6 flex flex-col gap-4 border-t border-teal-50 pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-600">
              {complimentary
                ? "You have full Premium access, so there is nothing to pay or set up."
                : trialing
                ? `Add a card to keep Premium for ${premiumAmount} a month after your trial. Without one, you go back to the free plan with nothing to pay, and your projects, tasks and documents stay.`
                : isPremium
                ? "Update your card, download invoices or cancel in the secure Stripe portal."
                : hasSubscriptionHistory
                  ? `Your Premium subscription has ended. Upgrade again for ${premiumAmount} a month.`
                  : `You're on the free plan. Unlock everything for ${premiumAmount} a month.`}
            </p>
            <div className="shrink-0">
              <BillingActions
                checkoutConfigured={checkoutConfigured && billingReady}
                portalConfigured={portalConfigured && billingReady}
                isPremium={isPremium}
                hasCustomer={hasSubscriptionHistory}
                annualConfigured={annualConfigured}
                priceLabels={priceLabels}
                annualSavings={annualSavings}
                compactUpgrade
                showUpgrade={!complimentary}
                portalLabel={trialing ? "Add a card or cancel" : isPremium ? "Manage subscription" : "Past invoices"}
              />
            </div>
          </div>
        </section>

        {showBeta ? <BetaProgramCard initial={showBeta} /> : null}

        <PlanCards
          free={plans.free}
          premium={plans.premium}
          premiumAmount={premiumAmount}
          currentPremium={onPremium}
          premiumAction={
            onPremium ? (
              <p className="rounded-full bg-teal-50 px-5 py-3 text-center text-sm font-medium text-teal-900">Your current plan</p>
            ) : (
              <BillingActions
                checkoutConfigured={checkoutConfigured && billingReady}
                portalConfigured={false}
                isPremium={false}
                hasCustomer={false}
                annualConfigured={annualConfigured}
                priceLabels={priceLabels}
                annualSavings={annualSavings}
                fullWidth
              />
            )
          }
          freeAction={
            <p className="rounded-full border border-slate-200 bg-white px-5 py-3 text-center text-sm font-medium text-slate-600">
              {onPremium ? "Included in Premium" : "Your current plan"}
            </p>
          }
        />

        <PlanComparison free={plans.free} premium={plans.premium} premiumAmount={premiumAmount} />

        <FaqSection id="billing-faq" title="Pricing questions" items={billingFaq(plans.free, plans.premium, premiumAmount)} className="max-w-4xl" />

        <footer className="pb-2 text-center">
          <p className="text-sm text-slate-600">
            To download your data or delete your account, go to{" "}
            <Link href="/account" className="font-medium text-teal-700 underline underline-offset-4 hover:text-teal-900">Your data</Link>.
          </p>
          {managesBeta ? <Link href="/admin/beta" className="mt-2 inline-block text-sm font-medium text-teal-700 underline underline-offset-4 hover:text-teal-900">Approve beta testers</Link> : null}
          <LegalLinks className="mt-6" />
        </footer>
      </div>
    </main>
    </AiSurface>
  );
}

async function PublicPlans() {
  const [plans, prices] = await Promise.all([getPlans(), getPremiumDisplayPrices().catch(() => ({}) as Awaited<ReturnType<typeof getPremiumDisplayPrices>>)]);
  const premiumAmount = prices.month ? formatAmount(prices.month) : `$${PREMIUM_PRICE_USD}`;
  const hasClerk = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
  const startButton = (label: string, primary: boolean) =>
    hasClerk ? (
      <HomeClerkAuthControls nextTarget="/billing" startLabel={label} />
    ) : (
      <Link
        href="/do"
        className={primary ? "rounded-full bg-teal-600 px-6 py-3 text-center text-sm font-medium text-white hover:bg-teal-700" : "rounded-full border border-teal-200 bg-white px-6 py-3 text-center text-sm font-medium text-teal-900 hover:bg-teal-50"}
      >
        {label}
      </Link>
    );

  return (
    <AiSurface>
    <main className={PAGE_LAYOUT}>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
        <PageHeading
          eyebrow="Pricing"
          title="Simple pricing for your AI assistant for work"
          subtitle={`Start free, no card needed. Upgrade to Premium for ${premiumAmount} a month when you need more, and cancel any time.`}
        />

        <PlanCards
          free={plans.free}
          premium={plans.premium}
          premiumAmount={premiumAmount}
          currentPremium={false}
          freeAction={<div className="flex flex-wrap justify-center gap-3">{startButton("Start free", false)}</div>}
          premiumAction={
            <div className="flex flex-col items-center gap-2">
              <div className="flex flex-wrap justify-center gap-3">{startButton("Get started", true)}</div>
              <p className="text-xs text-slate-500">Create a free account, then upgrade from this page.</p>
            </div>
          }
        />

        {betaOpen() && hasClerk ? <BetaProgramCard initial="visitor" /> : null}

        <PlanComparison free={plans.free} premium={plans.premium} premiumAmount={premiumAmount} />

        <FaqSection id="billing-faq" title="Pricing questions" items={billingFaq(plans.free, plans.premium, premiumAmount)} className="max-w-4xl" />

        <footer className="pb-2 text-center">
          <Link href="/about" className="text-sm font-medium text-teal-700 underline underline-offset-4 hover:text-teal-900">
            Learn more about Mate-E
          </Link>
          <LegalLinks className="mt-6" />
        </footer>
      </div>
    </main>
    </AiSurface>
  );
}

function PageHeading({ eyebrow, title, subtitle }: { eyebrow: string; title: string; subtitle: string }) {
  return (
    <header className="mx-auto max-w-3xl text-center">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700">{eyebrow}</p>
      <h1 className="ai-title mt-2 pb-1 text-3xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
      <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-slate-700 sm:text-lg">{subtitle}</p>
    </header>
  );
}

/** Free and Premium side by side; the highlights come from the Plan table, so they match the gates. */
function PlanCards({ free, premium, premiumAmount, currentPremium, freeAction, premiumAction }: {
  free: PlanDefinition;
  premium: PlanDefinition;
  premiumAmount: string;
  currentPremium: boolean;
  freeAction: ReactNode;
  premiumAction: ReactNode;
}) {
  const freeHighlights = [
    "Free AI task list generator",
    countText(free.features.projects, "projects"),
    `${free.aiRequestsPerDay} AI requests a day`,
    followUpHighlight(free.features.followUps),
    briefingHighlight(free.features.briefing),
  ];
  const premiumHighlights = [
    countText(premium.features.projects, "projects"),
    `${premium.aiRequestsPerDay} AI requests a day`,
    premium.features.calendarSync ? "Two-way Google Calendar sync" : null,
    premium.features.gmail ? "Gmail reply tracking and sending" : null,
    followUpHighlight(premium.features.followUps),
    briefingHighlight(premium.features.briefing),
    `Project memory: ${memoryText(premium.features.memoryDays).toLowerCase()}`,
  ].filter((item): item is string => Boolean(item));

  return (
    <section aria-label="Plans" className="mx-auto grid w-full max-w-4xl gap-5 md:grid-cols-2">
      <article className={`${CARD} flex flex-col p-7 sm:p-8`}>
        <h2 className="text-lg font-semibold text-slate-950">{free.name}</h2>
        <p className="mt-1 text-sm text-slate-600">Everything you need to try Mate-E.</p>
        <p className="mt-5 flex items-baseline gap-1.5">
          <span className="text-4xl font-semibold tracking-tight text-teal-950">$0</span>
          <span className="text-sm text-slate-500">forever</span>
        </p>
        <FeatureList items={freeHighlights} />
        <div className="mt-auto pt-7">{freeAction}</div>
      </article>

      <article className="ai-card ai-ring relative flex flex-col rounded-[2rem] border-2 border-teal-500 bg-white p-7 shadow-[0_24px_80px_rgba(15,118,110,0.14)] sm:p-8">
        <span className="absolute -top-3 left-7 rounded-full bg-teal-600 px-3 py-1 text-xs font-semibold text-white">
          {currentPremium ? "Your plan" : "Full workspace"}
        </span>
        <h2 className="text-lg font-semibold text-slate-950">{premium.name}</h2>
        <p className="mt-1 text-sm text-slate-600">Everything in Free, plus:</p>
        <p className="mt-5 flex items-baseline gap-1.5">
          <span className="text-4xl font-semibold tracking-tight text-teal-950">{premiumAmount}</span>
          <span className="text-sm text-slate-500">per month</span>
        </p>
        <FeatureList items={premiumHighlights} accent />
        <div className="mt-auto pt-7">{premiumAction}</div>
      </article>
    </section>
  );
}

function FeatureList({ items, accent = false }: { items: string[]; accent?: boolean }) {
  return (
    <ul className="mt-6 space-y-2.5 text-sm text-slate-700">
      {items.map((item) => (
        <li key={item} className="flex gap-2.5">
          <svg viewBox="0 0 20 20" className={`mt-0.5 h-4 w-4 shrink-0 ${accent ? "text-teal-600" : "text-slate-400"}`} fill="currentColor" aria-hidden="true">
            <path fillRule="evenodd" d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0L3.3 9.7a1 1 0 1 1 1.4-1.4l3.8 3.8 6.8-6.8a1 1 0 0 1 1.4 0Z" clipRule="evenodd" />
          </svg>
          {item}
        </li>
      ))}
    </ul>
  );
}

/** Free vs Premium, straight from the Plan table, so the page always matches the gates. */
function PlanComparison({ free, premium, premiumAmount }: { free: PlanDefinition; premium: PlanDefinition; premiumAmount: string }) {
  const tableRows: Array<{ label: string; free: string; premium: string }> = [
    { label: "Projects", free: countText(free.features.projects, "projects"), premium: countText(premium.features.projects, "projects") },
    { label: "AI requests", free: `${free.aiRequestsPerDay} a day`, premium: `${premium.aiRequestsPerDay} a day` },
    { label: "AI task plans", free: "Included", premium: "Included" },
    { label: "Project memory", free: memoryText(free.features.memoryDays), premium: memoryText(premium.features.memoryDays) },
    { label: "Morning briefing", free: briefingText(free.features.briefing), premium: briefingText(premium.features.briefing) },
    { label: "Google Calendar sync", free: free.features.calendarSync ? "Two-way" : "—", premium: premium.features.calendarSync ? "Two-way" : "—" },
    { label: "Gmail for follow-ups", free: free.features.gmail ? "Included" : "—", premium: premium.features.gmail ? "Included" : "—" },
    { label: "Follow-ups", free: followUpText(free.features.followUps), premium: followUpText(premium.features.followUps) },
    {
      label: "Scheduled instructions",
      free: free.features.scheduledInstructions === null ? "Unlimited" : `${free.features.scheduledInstructions}`,
      premium: premium.features.scheduledInstructions === null ? "Unlimited" : `Up to ${premium.features.scheduledInstructions}`,
    },
    {
      label: "Background jobs",
      free: free.features.agentJobsPerDay === null ? "Unlimited" : `${free.features.agentJobsPerDay} a day`,
      premium: premium.features.agentJobsPerDay === null ? "Unlimited" : `${premium.features.agentJobsPerDay} a day`,
    },
  ];
  return (
    <section aria-labelledby="compare-heading" className={`${CARD} mx-auto w-full max-w-4xl p-6 sm:p-8`}>
      <h2 id="compare-heading" className="text-center text-xl font-semibold tracking-tight text-teal-950 sm:text-2xl">Compare plans</h2>
      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-teal-100">
              <th scope="col" className="py-3 pr-4 font-medium"><span className="sr-only">Feature</span></th>
              <th scope="col" className="py-3 pr-4 font-semibold text-slate-950">{free.name}</th>
              <th scope="col" className="py-3 font-semibold text-teal-800">{premium.name}<span className="block text-xs font-medium sm:inline sm:text-sm"><span className="hidden sm:inline"> · </span>{premiumAmount}/month</span></th>
            </tr>
          </thead>
          <tbody>
            {tableRows.map((item) => (
              <tr key={item.label} className="border-b border-slate-100 last:border-0">
                <th scope="row" className="py-3 pr-4 font-medium text-slate-700">{item.label}</th>
                <td className="py-3 pr-4 text-slate-600">{item.free}</td>
                <td className="py-3 font-medium text-slate-950">{item.premium}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Answers built from the Plan table, so they always match the limits the app enforces. */
function billingFaq(free: PlanDefinition, premium: PlanDefinition, premiumAmount: string): FaqItem[] {
  return [
    {
      question: "Do I need a credit card to start?",
      answer: `No. The Free plan costs nothing and needs no card. It includes the AI task list generator, ${countText(free.features.projects, "projects").toLowerCase()} and ${free.aiRequestsPerDay} AI requests a day for things like emails, documents and presentations, and it does not expire.`,
    },
    {
      question: "What do I get with Premium?",
      answer: `Premium is ${premiumAmount} a month. It gives you ${countText(premium.features.projects, "projects").toLowerCase()}, ${premium.aiRequestsPerDay} AI requests a day, two-way Google Calendar sync, Gmail reply tracking and sending, unlimited client follow-ups, a morning briefing every day and project memory that keeps your full history.`,
    },
    {
      question: "What counts as an AI request?",
      answer: "Each time you ask Mate-E to do something, such as draft an email, write a document, build a presentation or answer a question, counts as one request, however much work it does behind the scenes. Scheduled jobs that run on their own do not count. Your allowance resets every day at midnight UTC.",
    },
    {
      question: "Can I cancel any time?",
      answer: "Yes. On this page, choose Manage subscription to open the secure Stripe billing portal, where you can cancel, update your card or download invoices. If you cancel, Premium stays on until the end of the period you have paid for.",
    },
    {
      question: "How are payments handled?",
      answer: "Payments are processed by Stripe. Mate-E receives only your subscription status and billing identifiers, never your full card number.",
    },
  ];
}

function pickSearchParam(value: string | string[] | undefined) {
  if (Array.isArray(value)) {
    return value[0] || "";
  }

  return value || "";
}

function buildBanner(checkoutState: string, isPremium: boolean) {
  if (checkoutState === "trial") {
    return isPremium
      ? { tone: "success" as const, message: "Your 30 days of Premium have started. Everything is unlocked." }
      : { tone: "warning" as const, message: "Your trial is being switched on. Refresh this page in a moment." };
  }
  if (checkoutState === "success" && isPremium) {
    return { tone: "success" as const, message: "Welcome to Premium. Everything is unlocked." };
  }
  if (checkoutState === "success") {
    return { tone: "warning" as const, message: "Payment received. Your Premium access will switch on in a moment; refresh this page shortly." };
  }
  if (checkoutState === "canceled") {
    return { tone: "warning" as const, message: "Checkout was canceled. You haven't been charged." };
  }
  return null;
}

function statusLabel(status: string | null, isPremium: boolean, billingReady: boolean) {
  if (!billingReady) return "Unavailable";
  if (status === "trialing") return "Trial";
  if (status === "past_due" || status === "unpaid") return "Payment due";
  if (status === "canceled") return isPremium ? "Ends soon" : "Canceled";
  return isPremium ? "Active" : "Free plan";
}

function formatPeriodEnd(value: Date | null) {
  if (!value) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(value);
}

function formatAmount(price: DisplayPrice) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: price.currency.toUpperCase(),
    minimumFractionDigits: price.amount % 100 ? 2 : 0,
  }).format(price.amount / 100);
}

function formatPrice(price: DisplayPrice) {
  return `${formatAmount(price)}/${price.interval}`;
}

/** "Save 18%" when a year costs less than twelve months. */
function savingsLabel(month: DisplayPrice, year: DisplayPrice) {
  if (month.currency !== year.currency || month.amount <= 0) return null;
  const percent = Math.round((1 - year.amount / (month.amount * 12)) * 100);
  return percent >= 5 ? `Save ${percent}%` : null;
}

function countText(value: number | null, unit: string) {
  return value === null ? `Unlimited ${unit}` : `${value} ${unit}`;
}

function memoryText(days: number | null) {
  return days === null ? "Full history" : `Last ${days} days`;
}

function briefingText(value: "daily" | "weekly") {
  return value === "daily" ? "Every day" : "Weekly, on Mondays";
}

function followUpHighlight(value: number | null) {
  return value === null ? "Unlimited client follow-ups" : `Up to ${value} client follow-ups at a time`;
}

function briefingHighlight(value: "daily" | "weekly") {
  return value === "daily" ? "Morning briefing every day" : "Weekly morning briefing on Mondays";
}

function followUpText(value: number | null) {
  return value === null ? "Unlimited" : `${value} at a time`;
}
