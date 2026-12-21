import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import BillingActions from "@/components/BillingActions";
import HomeClerkAuthControls from "@/components/HomeClerkAuthControls";
import { hasPremiumAccess } from "@/lib/billing";
import { getUserBillingState } from "@/lib/db";
import { getPremiumDisplayPrices, isAnnualBillingConfigured, isStripeCheckoutConfigured, type DisplayPrice } from "@/lib/stripe";
import { entitlementsFor, getPlans, remainingAi, type PlanDefinition } from "@/lib/entitlements";
import { PREMIUM_PRICE_USD } from "@/lib/site";

export const dynamic = "force-dynamic";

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

  const isPremium = billingState.plan === "premium" || hasPremiumAccess(billingState.stripeSubscriptionStatus, billingState.stripeCurrentPeriodEnd);
  const [plans, prices, entitlements, allowance] = await Promise.all([
    getPlans(),
    getPremiumDisplayPrices(),
    billingState.userId ? entitlementsFor(billingState.userId).catch(() => null) : Promise.resolve(null),
    billingState.userId ? remainingAi(billingState.userId).catch(() => null) : Promise.resolve(null),
  ]);
  const annualConfigured = isAnnualBillingConfigured() && Boolean(prices.year);
  const priceLabels = { month: prices.month ? formatPrice(prices.month) : undefined, year: prices.year ? formatPrice(prices.year) : undefined };
  const annualSavings = prices.month && prices.year ? savingsLabel(prices.month, prices.year) : null;
  // Team accounts get Premium features without a subscription.
  const internalAccess = Boolean(entitlements?.internal && !isPremium);
  const banner = buildBanner(checkoutState, isPremium);
  const billingReady = billingState.billingColumnsReady;

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-10">
      <section className="rounded-[2rem] border border-slate-200 bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 p-7 text-white shadow-[0_24px_90px_rgba(15,23,42,0.24)]">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-200">Billing</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Mate-E Premium</h1>
        <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-200">
          Upgrade this account to Premium, manage payment details, or confirm the current subscription state.
        </p>
      </section>

      {banner ? (
        <section className={banner.tone === "success"
          ? "rounded-[1.5rem] border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm text-emerald-900"
          : "rounded-[1.5rem] border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900"
        }>
          {banner.message}
        </section>
      ) : null}

      <section>
        <article className="rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Current plan</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
            {isPremium ? "Premium" : internalAccess ? "Free (team account: Premium features on)" : "Free"}
          </h2>
          {allowance ? (
            <p className="mt-2 text-sm text-slate-600">
              Today: {allowance.used} of {allowance.limit} AI requests used. Resets at midnight UTC.
            </p>
          ) : null}
          <div className="mt-5 space-y-3 text-sm text-slate-700">
            <p>
              Stripe status: <span className="font-medium text-slate-950">{billingState.stripeSubscriptionStatus || (billingReady ? "Not subscribed" : "Database sync pending")}</span>
            </p>
            <p>
              Access through: <span className="font-medium text-slate-950">{formatPeriodEnd(billingState.stripeCurrentPeriodEnd)}</span>
            </p>
            <p>
              Customer record: <span className="font-medium text-slate-950">{billingState.stripeCustomerId ? "Linked" : (billingReady ? "Not linked yet" : "Unavailable")}</span>
            </p>
            {!billingReady ? (
              <p className="rounded-[1rem] border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900">
                Billing storage is not fully available in this deployment yet. Checkout and subscription management will stay disabled until billing data becomes readable.
              </p>
            ) : null}
          </div>

          <div className="mt-6">
            <BillingActions
              checkoutConfigured={checkoutConfigured && billingReady}
              portalConfigured={portalConfigured && billingReady}
              isPremium={isPremium}
              hasCustomer={Boolean(billingState.stripeCustomerId)}
              annualConfigured={annualConfigured}
              priceLabels={priceLabels}
              annualSavings={annualSavings}
            />
          </div>
        </article>
      </section>

      <PlanComparison
        free={plans.free}
        premium={plans.premium}
        currentPremium={isPremium}
        premiumPrice={priceLabels.month ?? (plans.premium.priceCents ? `$${(plans.premium.priceCents / 100).toFixed(2)}/month` : null)}
      />
      <p className="text-sm text-slate-600">
        To download your data or delete your account, go to <Link href="/account" className="font-medium text-cyan-800 hover:underline">Your data</Link>.
      </p>
    </main>
  );
}

async function PublicPlans() {
  const [plans, prices] = await Promise.all([getPlans(), getPremiumDisplayPrices().catch(() => ({ month: null, year: null }))]);
  const premiumPrice = prices.month ? formatPrice(prices.month) : plans.premium.priceCents ? `$${(plans.premium.priceCents / 100).toFixed(2)}/month` : null;
  const hasClerk = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-10">
      <section className="rounded-[2rem] border border-slate-200 bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 p-7 text-white shadow-[0_24px_90px_rgba(15,23,42,0.24)]">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-200">Plans</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Free to start; Premium is ${PREMIUM_PRICE_USD} per month</h1>
        <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-200">
          Start on the free plan and upgrade to Premium whenever you need more.
        </p>
      </section>
      <PlanComparison free={plans.free} premium={plans.premium} currentPremium={false} premiumPrice={premiumPrice} signedOut />
      <section className="flex flex-col items-center gap-3 rounded-[1.75rem] border border-teal-100 bg-white p-6 text-center shadow-sm">
        <p className="text-sm text-slate-700">Create a free account to get started. You can upgrade from this page any time.</p>
        {hasClerk ? (
          <HomeClerkAuthControls nextTarget="/billing" startLabel="Get started" />
        ) : (
          <Link href="/do" className="rounded-full bg-teal-600 px-6 py-3 text-sm font-medium text-white hover:bg-teal-700">Get started</Link>
        )}
        <Link href="/about" className="text-sm font-medium text-teal-700 underline underline-offset-4">Back to About</Link>
      </section>
    </main>
  );
}

function pickSearchParam(value: string | string[] | undefined) {
  if (Array.isArray(value)) {
    return value[0] || "";
  }

  return value || "";
}

function buildBanner(checkoutState: string, isPremium: boolean) {
  if (checkoutState === "success" && isPremium) {
    return {
      tone: "success" as const,
      message: "Premium is active for this account.",
    };
  }

  if (checkoutState === "success") {
    return {
      tone: "warning" as const,
      message: "Checkout completed. Stripe is still syncing the subscription state through the webhook.",
    };
  }

  if (checkoutState === "canceled") {
    return {
      tone: "warning" as const,
      message: "Checkout was canceled before payment completed.",
    };
  }

  return null;
}

function formatPeriodEnd(value: Date | null) {
  if (!value) {
    return "No active renewal date";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(value);
}

function formatPrice(price: DisplayPrice) {
  const amount = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: price.currency.toUpperCase(),
    minimumFractionDigits: price.amount % 100 ? 2 : 0,
  }).format(price.amount / 100);
  return `${amount}/${price.interval}`;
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

function followUpText(value: number | null) {
  return value === null ? "Unlimited" : `${value} at a time`;
}

/** Free vs Premium, straight from the Plan table, so the page always matches the gates. */
function PlanComparison({ free, premium, currentPremium, premiumPrice, signedOut = false }: {
  free: PlanDefinition;
  premium: PlanDefinition;
  currentPremium: boolean;
  premiumPrice: string | null;
  signedOut?: boolean;
}) {
  const tableRows: Array<{ label: string; free: string; premium: string }> = [
    { label: "Projects", free: countText(free.features.projects, "projects"), premium: countText(premium.features.projects, "projects") },
    { label: "AI requests", free: `${free.aiRequestsPerDay} a day`, premium: `${premium.aiRequestsPerDay} a day` },
    { label: "AI task plans", free: "Included", premium: "Included" },
    { label: "Project memory", free: memoryText(free.features.memoryDays), premium: memoryText(premium.features.memoryDays) },
    { label: "Morning briefing", free: briefingText(free.features.briefing), premium: briefingText(premium.features.briefing) },
    { label: "Google Calendar sync", free: free.features.calendarSync ? "Two-way" : "Not included", premium: premium.features.calendarSync ? "Two-way" : "Not included" },
    { label: "Gmail for follow-ups", free: free.features.gmail ? "Included" : "Not included", premium: premium.features.gmail ? "Included" : "Not included" },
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
    <section aria-labelledby="compare-heading" className="rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <h2 id="compare-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Compare plans</h2>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[28rem] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th scope="col" className="py-2 pr-4 font-medium"><span className="sr-only">Feature</span></th>
              <th scope="col" className="py-2 pr-4 font-semibold text-slate-950">{free.name}{currentPremium || signedOut ? "" : " · your plan"}</th>
              <th scope="col" className="py-2 font-semibold text-teal-800">{premium.name}{premiumPrice ? ` · ${premiumPrice}` : ""}{currentPremium ? " · your plan" : ""}</th>
            </tr>
          </thead>
          <tbody>
            {tableRows.map((item) => (
              <tr key={item.label} className="border-b border-slate-100 last:border-0">
                <th scope="row" className="py-2.5 pr-4 font-medium text-slate-700">{item.label}</th>
                <td className="py-2.5 pr-4 text-slate-600">{item.free}</td>
                <td className="py-2.5 text-slate-950">{item.premium}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
