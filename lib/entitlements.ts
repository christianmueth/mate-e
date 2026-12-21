import { prisma } from "@/lib/db";
import { hasPremiumAccess } from "@/lib/billing";
import { hasComplimentaryPremium } from "@/lib/complimentaryAccess";

/**
 * Plans and entitlements (build guide, "Billing tiers and usage limits"). Every feature
 * gate goes through `can` / `limitOf`, and AI usage through `remainingAi`, so tiers change
 * by editing the Plan table instead of code. Checks run in the API, not only the UI.
 */

export type PlanId = "free" | "premium";

export type PlanFeatures = {
  /** Projects a user can have; null = unlimited. */
  projects: number | null;
  /** How far back project memory reaches in AI calls, in days; null = all of it. */
  memoryDays: number | null;
  /** Morning briefing: every day, or a weekly digest on Mondays. */
  briefing: "daily" | "weekly";
  calendarSync: boolean;
  /** Gmail for follow-ups (reply detection, thread summaries, sending). */
  gmail: boolean;
  /** Active follow-ups at a time; null = unlimited. */
  followUps: number | null;
  /** Custom scheduled instructions besides the briefing and weekly review. */
  scheduledInstructions: number | null;
  /** Background agent jobs a user can start per day; null = unlimited. */
  agentJobsPerDay: number | null;
};

export type PlanDefinition = {
  id: PlanId;
  name: string;
  priceCents: number | null;
  annualPriceCents: number | null;
  aiRequestsPerDay: number;
  features: PlanFeatures;
};

/** Used when the Plan table is missing a row (before the migration, or a bad edit). */
export const DEFAULT_PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: "free",
    name: "Free",
    priceCents: 0,
    annualPriceCents: 0,
    aiRequestsPerDay: 5,
    features: { projects: 2, memoryDays: 7, briefing: "weekly", calendarSync: false, gmail: false, followUps: 3, scheduledInstructions: 1, agentJobsPerDay: 1 },
  },
  premium: {
    id: "premium",
    name: "Premium",
    priceCents: null,
    annualPriceCents: null,
    aiRequestsPerDay: 100,
    features: { projects: null, memoryDays: null, briefing: "daily", calendarSync: true, gmail: true, followUps: null, scheduledInstructions: 10, agentJobsPerDay: 10 },
  },
};

const CACHE_MS = 60_000;
let cache: { at: number; plans: Record<PlanId, PlanDefinition> } | null = null;

function limitValue(value: unknown, fallback: number | null) {
  if (value === null) return null;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

/** A Plan row merged over the defaults, so a missing or malformed field can't open a gate. */
export function sanitizePlan(id: PlanId, row: { name?: unknown; priceCents?: unknown; annualPriceCents?: unknown; aiRequestsPerDay?: unknown; features?: unknown } | null): PlanDefinition {
  const base = DEFAULT_PLANS[id];
  if (!row) return base;
  const raw = (row.features && typeof row.features === "object" && !Array.isArray(row.features) ? row.features : {}) as Record<string, unknown>;
  const features: PlanFeatures = {
    projects: "projects" in raw ? limitValue(raw.projects, base.features.projects) : base.features.projects,
    memoryDays: "memoryDays" in raw ? limitValue(raw.memoryDays, base.features.memoryDays) : base.features.memoryDays,
    briefing: raw.briefing === "daily" || raw.briefing === "weekly" ? raw.briefing : base.features.briefing,
    calendarSync: typeof raw.calendarSync === "boolean" ? raw.calendarSync : base.features.calendarSync,
    gmail: typeof raw.gmail === "boolean" ? raw.gmail : base.features.gmail,
    followUps: "followUps" in raw ? limitValue(raw.followUps, base.features.followUps) : base.features.followUps,
    scheduledInstructions: "scheduledInstructions" in raw ? limitValue(raw.scheduledInstructions, base.features.scheduledInstructions) : base.features.scheduledInstructions,
    agentJobsPerDay: "agentJobsPerDay" in raw ? limitValue(raw.agentJobsPerDay, base.features.agentJobsPerDay) : base.features.agentJobsPerDay,
  };
  return {
    id,
    name: typeof row.name === "string" && row.name.trim() ? row.name.trim() : base.name,
    priceCents: limitValue(row.priceCents, base.priceCents),
    annualPriceCents: limitValue(row.annualPriceCents, base.annualPriceCents),
    aiRequestsPerDay: limitValue(row.aiRequestsPerDay, base.aiRequestsPerDay) ?? base.aiRequestsPerDay,
    features,
  };
}

export async function getPlans(): Promise<Record<PlanId, PlanDefinition>> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.plans;
  let rows: Array<{ id: string; name: string; priceCents: number | null; annualPriceCents: number | null; aiRequestsPerDay: number; features: unknown }> = [];
  try {
    rows = await prisma.plan.findMany();
  } catch (error) {
    console.warn("[entitlements] plans unavailable, using defaults:", error instanceof Error ? error.message : error);
  }
  const plans = {
    free: sanitizePlan("free", rows.find((row) => row.id === "free") ?? null),
    premium: sanitizePlan("premium", rows.find((row) => row.id === "premium") ?? null),
  };
  cache = { at: Date.now(), plans };
  return plans;
}

/** For tests and after editing plans. */
export function clearPlanCache() {
  cache = null;
}

export type Entitlements = { userId: string; planId: PlanId; premium: boolean; internal: boolean; complimentary: boolean; plan: PlanDefinition };

/**
 * The plan a user is on. Premium when their subscription is active; the team's own
 * accounts (User.isInternal) get Premium too so they can use and test every feature,
 * and so do complimentary accounts (lib/complimentaryAccess.ts).
 */
export async function entitlementsFor(userId: string): Promise<Entitlements> {
  const [user, plans] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { clerkUserId: true, plan: true, stripeSubscriptionStatus: true, stripeCurrentPeriodEnd: true, isInternal: true },
    }).catch(() => null),
    getPlans(),
  ]);
  const internal = Boolean(user?.isInternal);
  const paying = user?.plan === "PREMIUM" || hasPremiumAccess(user?.stripeSubscriptionStatus ?? null, user?.stripeCurrentPeriodEnd ?? null);
  const complimentary = !paying && !internal && (await hasComplimentaryPremium(user?.clerkUserId));
  const planId: PlanId = paying || internal || complimentary ? "premium" : "free";
  return { userId, planId, premium: planId === "premium", internal, complimentary, plan: plans[planId] };
}

export type BooleanFeature = "calendarSync" | "gmail" | "dailyBriefing";
export type LimitFeature = "projects" | "memoryDays" | "followUps" | "scheduledInstructions" | "agentJobsPerDay";

/** Whether the user's plan includes a feature. */
export async function can(userId: string, feature: BooleanFeature) {
  const { plan } = await entitlementsFor(userId);
  if (feature === "dailyBriefing") return plan.features.briefing === "daily";
  return plan.features[feature];
}

/** The user's limit for a counted feature; null means unlimited. */
export async function limitOf(userId: string, feature: LimitFeature) {
  const { plan } = await entitlementsFor(userId);
  return plan.features[feature];
}

/** Memory older than this is left out of AI calls on the user's plan; null = no cutoff. */
export async function memoryCutoff(userId: string, now = new Date()) {
  const days = await limitOf(userId, "memoryDays");
  return days === null ? null : new Date(now.getTime() - days * 86_400_000);
}

// ---------------------------------------------------------------------------
// AI requests per day

/**
 * Features with their own daily allowances (study tools and the calendar scheduling
 * assistant) are not counted against the assistant's daily AI requests.
 */
const SEPARATELY_LIMITED = new Set(["flashcards", "study_notes", "presentation_plan", "schedule_assist"]);

export function countsTowardAiLimit(properties: unknown) {
  const props = (properties && typeof properties === "object" ? properties : {}) as Record<string, unknown>;
  // Background work (scheduled runs, monitors) never counts against the user.
  if (props.trigger === "schedule" || props.trigger === "monitor") return false;
  const feature = typeof props.feature === "string" ? props.feature : "";
  if (SEPARATELY_LIMITED.has(feature) || feature.startsWith("board_")) return false;
  return true;
}

export function startOfUtcDay(now: Date) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Daily allowances were reset for everyone at this moment: earlier usage no longer counts, but
 * stays recorded for metrics. To reset again, set USAGE_RESET_AT (an ISO date and time) or
 * change this value. It has no effect once that UTC day is over.
 */
const USAGE_RESET_AT = "2026-12-21T06:48:00Z";

/** Where today's usage counting starts: midnight UTC, or the latest reset if that is later. */
export function usageWindowStart(now: Date) {
  const midnight = startOfUtcDay(now);
  const reset = new Date(process.env.USAGE_RESET_AT || USAGE_RESET_AT);
  // A mistyped or future reset is ignored, so it can't switch the limits off.
  return reset > midnight && reset <= now ? reset : midnight;
}

export type AiAllowance = { planId: PlanId; premium: boolean; limit: number; used: number; remaining: number };

/**
 * AI requests left today (UTC day). Counts the user's own successful requests, recorded
 * once per request as the "ai_request" event; a failed call records nothing, and a
 * request that makes several model calls counts once.
 */
export async function remainingAi(userId: string, now = new Date()): Promise<AiAllowance> {
  const [{ planId, premium, plan }, events] = await Promise.all([
    entitlementsFor(userId),
    prisma.analyticsEvent.findMany({
      where: { userId, name: "ai_request", createdAt: { gte: usageWindowStart(now) } },
      select: { properties: true },
      take: 2000,
    }).catch(() => [] as Array<{ properties: unknown }>),
  ]);
  const used = events.filter((event) => countsTowardAiLimit(event.properties)).length;
  const limit = plan.aiRequestsPerDay;
  return { planId, premium, limit, used, remaining: Math.max(0, limit - used) };
}

export class EntitlementError extends Error {
  readonly code = "SUBSCRIPTION_REQUIRED";
  constructor(message: string, readonly status = 402) {
    super(message);
  }
}

/** Throws EntitlementError when a new project would go over the plan's project limit. */
export async function assertCanCreateProject(userId: string) {
  const limit = await limitOf(userId, "projects");
  if (limit === null) return;
  // Archived projects don't count, so archiving is a way to make room.
  const count = await prisma.workspaceProject.count({ where: { userId, deletedAt: null, status: { not: "ARCHIVED" } } });
  if (count >= limit) {
    throw new EntitlementError(`The Free plan includes ${limit} projects. Archive or delete one, or upgrade to Premium for unlimited projects.`);
  }
}
