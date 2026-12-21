import Stripe from "stripe";

declare global {
  // eslint-disable-next-line no-var
  var stripeClient: Stripe | undefined;
}

function readEnv(name: string) {
  return String(process.env[name] || "").trim();
}

function requireEnv(name: string, label: string) {
  const value = readEnv(name);
  if (!value) {
    throw new Error(`${label} is not configured.`);
  }
  return value;
}

export function getAppUrl() {
  const explicitUrl = readEnv("NEXT_PUBLIC_APP_URL");
  if (explicitUrl) {
    return explicitUrl.replace(/\/+$/, "");
  }

  const vercelUrl = readEnv("VERCEL_URL");
  if (vercelUrl) {
    return `https://${vercelUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  }

  return "http://localhost:3000";
}

/**
 * Premium's monthly Stripe price ($11.99/month). Kept in code, next to the price shown in
 * lib/site.ts, so the page and checkout can't drift apart; it replaces the old
 * STRIPE_PREMIUM_PRICE_ID environment variable, which is no longer read.
 */
export const PREMIUM_MONTHLY_PRICE_ID = "price_1Uov6kFqfIdVyPBDo5iobt5K";

export function isStripeCheckoutConfigured() {
  return Boolean(readEnv("STRIPE_SECRET_KEY"));
}

export function isStripeBillingConfigured() {
  return isStripeCheckoutConfigured() && Boolean(readEnv("STRIPE_WEBHOOK_SECRET"));
}

export function getStripePremiumPriceId() {
  return PREMIUM_MONTHLY_PRICE_ID;
}

export function getStripeWebhookSecret() {
  return requireEnv("STRIPE_WEBHOOK_SECRET", "Stripe webhook secret");
}

export function getStripe() {
  if (!global.stripeClient) {
    global.stripeClient = new Stripe(requireEnv("STRIPE_SECRET_KEY", "Stripe secret key"));
  }

  return global.stripeClient;
}

export type BillingInterval = "month" | "year";

/** Annual billing is offered when STRIPE_PREMIUM_ANNUAL_PRICE_ID is set (a yearly recurring price). */
export function getStripePriceId(interval: BillingInterval) {
  if (interval === "year") {
    const annual = readEnv("STRIPE_PREMIUM_ANNUAL_PRICE_ID");
    if (!annual) throw new Error("Annual billing is not configured.");
    return annual;
  }
  return getStripePremiumPriceId();
}

export function isAnnualBillingConfigured() {
  return isStripeCheckoutConfigured() && Boolean(readEnv("STRIPE_PREMIUM_ANNUAL_PRICE_ID"));
}

export type DisplayPrice = { amount: number; currency: string; interval: BillingInterval };

let priceCache: { at: number; prices: Partial<Record<BillingInterval, DisplayPrice>> } | null = null;

/** Premium's monthly and yearly prices from Stripe, for display. Cached for 10 minutes. */
export async function getPremiumDisplayPrices(): Promise<Partial<Record<BillingInterval, DisplayPrice>>> {
  if (priceCache && Date.now() - priceCache.at < 600_000) return priceCache.prices;
  const prices: Partial<Record<BillingInterval, DisplayPrice>> = {};
  if (!isStripeCheckoutConfigured()) return prices;
  const ids: Array<[BillingInterval, string]> = [["month", PREMIUM_MONTHLY_PRICE_ID]];
  if (readEnv("STRIPE_PREMIUM_ANNUAL_PRICE_ID")) ids.push(["year", readEnv("STRIPE_PREMIUM_ANNUAL_PRICE_ID")]);
  await Promise.all(ids.map(async ([interval, id]) => {
    try {
      const price = await getStripe().prices.retrieve(id);
      if (typeof price.unit_amount === "number") prices[interval] = { amount: price.unit_amount, currency: price.currency, interval };
    } catch (error) {
      console.warn("[stripe] price lookup failed:", error instanceof Error ? error.message : error);
    }
  }));
  priceCache = { at: Date.now(), prices };
  return prices;
}
