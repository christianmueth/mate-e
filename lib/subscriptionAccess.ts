import { hasPremiumAccess } from "@/lib/billing";
import { getUserBillingState, prisma } from "@/lib/db";
import { getPlans, remainingAi } from "@/lib/entitlements";

export const FREE_TUTOR_CHAT_DAILY_LIMIT = 5;
export const FREE_PRESENTATION_PLAN_DAILY_LIMIT = 2;
export const FREE_WHITEBOARD_ASSIST_DAILY_LIMIT = 3;
export const FREE_SCHEDULE_ASSIST_DAILY_LIMIT = 3;

export type UsageEntitlement = {
  plan: "free" | "premium";
  premiumActive: boolean;
  dailyCount: number;
  dailyLimit: number | null;
  remaining: number | null;
  locked: boolean;
  message: string;
};

export type TutorChatEntitlement = UsageEntitlement;

type UsageEntitlementOptions = {
  mode: string;
  freeDailyLimit: number;
  featureLabel: string;
};

/**
 * The plan's daily AI requests (build guide, billing): the assistant, project guidance and
 * plan building share one allowance from the Plan table, counted by `remainingAi`.
 */
export async function getTutorChatEntitlement(clerkUserId: string): Promise<TutorChatEntitlement> {
  const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } }).catch(() => null);
  if (!user) {
    return {
      plan: "free",
      premiumActive: false,
      dailyCount: 0,
      dailyLimit: FREE_TUTOR_CHAT_DAILY_LIMIT,
      remaining: FREE_TUTOR_CHAT_DAILY_LIMIT,
      locked: false,
      message: `Free plan includes ${FREE_TUTOR_CHAT_DAILY_LIMIT} AI requests per day.`,
    };
  }
  const allowance = await remainingAi(user.id);
  const label = `AI request${allowance.limit === 1 ? "" : "s"}`;
  return {
    plan: allowance.premium ? "premium" : "free",
    premiumActive: allowance.premium,
    dailyCount: allowance.used,
    dailyLimit: allowance.limit,
    remaining: allowance.remaining,
    locked: allowance.remaining <= 0,
    message: allowance.remaining > 0
      ? `${allowance.remaining} of ${allowance.limit} ${label} left today.`
      : allowance.premium
        ? `You've used today's ${allowance.limit} ${label}. They reset at midnight UTC.`
        : `Free plan limit reached (${allowance.limit} a day). Upgrade to Premium for ${(await getPlans()).premium.aiRequestsPerDay} a day.`,
  };
}

export async function getPresentationPlanEntitlement(clerkUserId: string): Promise<UsageEntitlement> {
  return getUsageEntitlement(clerkUserId, {
    mode: "presentation_plan",
    freeDailyLimit: FREE_PRESENTATION_PLAN_DAILY_LIMIT,
    featureLabel: "presentation plans",
  });
}

export async function getWhiteboardAssistEntitlement(clerkUserId: string): Promise<UsageEntitlement> {
  return getUsageEntitlement(clerkUserId, {
    mode: "whiteboard_assist",
    freeDailyLimit: FREE_WHITEBOARD_ASSIST_DAILY_LIMIT,
    featureLabel: "whiteboard assists",
  });
}

export async function getScheduleAssistEntitlement(clerkUserId: string): Promise<UsageEntitlement> {
  return getUsageEntitlement(clerkUserId, {
    mode: "schedule_assist",
    freeDailyLimit: FREE_SCHEDULE_ASSIST_DAILY_LIMIT,
    featureLabel: "AI schedule assists",
  });
}

async function getUsageEntitlement(clerkUserId: string, options: UsageEntitlementOptions): Promise<UsageEntitlement> {
  const billingState = await getUserBillingState(clerkUserId);
  const premiumActive = billingState.plan === "premium"
    || hasPremiumAccess(billingState.stripeSubscriptionStatus, billingState.stripeCurrentPeriodEnd);

  if (!billingState.userId) {
    return {
      plan: "free",
      premiumActive: false,
      dailyCount: 0,
      dailyLimit: options.freeDailyLimit,
      remaining: options.freeDailyLimit,
      locked: false,
      message: `Free plan includes ${options.freeDailyLimit} ${options.featureLabel} per day.`,
    };
  }

  const { start, end } = getTodayRange();
  const dailyCount = await prisma.reasoningRun.count({
    where: {
      userId: billingState.userId,
      mode: options.mode,
      createdAt: {
        gte: start,
        lt: end,
      },
    },
  }).catch(() => 0);

  if (premiumActive) {
    return {
      plan: "premium",
      premiumActive: true,
      dailyCount,
      dailyLimit: null,
      remaining: null,
      locked: false,
      message: `Premium includes unlimited ${options.featureLabel}.`,
    };
  }

  const remaining = Math.max(0, options.freeDailyLimit - dailyCount);
  return {
    plan: "free",
    premiumActive: false,
    dailyCount,
    dailyLimit: options.freeDailyLimit,
    remaining,
    locked: remaining <= 0,
    message: remaining > 0
      ? `${remaining} of ${options.freeDailyLimit} ${options.featureLabel} left today.`
      : `Free plan limit reached. Upgrade to Premium for more ${options.featureLabel}.`,
  };
}

function getTodayRange() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}
