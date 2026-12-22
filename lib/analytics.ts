import { Prisma } from "@prisma/client";
import { after } from "next/server";
import { prisma } from "@/lib/db";

/**
 * Product analytics (build guide, Phase 0). One AnalyticsEvent row per meaningful action.
 *
 * Event names are a fixed list so dashboards stay queryable; add new names here.
 */
export const ANALYTICS_EVENTS = [
  // Activation
  "signup",
  "project_created",
  "task_created",
  // AI usage and acceptance
  "ai_request",
  "ai_output_accepted",
  "assistant_action_undone",
  // Project memory
  "memory_edited",
  "welcome_back_shown",
  // Scheduled instructions and briefing
  "scheduled_run",
  "autopilot_checked",
  "inbox_decided",
  "briefing_opened",
  "briefing_clicked",
  "briefing_action",
  "scheduled_instruction_created",
  // Follow-ups
  "follow_up_created",
  "follow_up_resolved",
  // Goals and weekly review
  "goal_created",
  "goal_status_changed",
  // Documents and research
  "document_drafted",
  "web_research",
  "agent_job_started",
  "agent_job_finished",
  "gmail_connected",
  "follow_up_auto_replied",
  "reply_alert_sent",
  "email_tracked",
  "email_drafted",
  "reply_alerts_toggled",
  "email_sent",
  // The owner's "Send me a test email" on the Do page, when it was accepted for delivery.
  "email_test_sent",
  "email_scheduled",
  "follow_up_rescheduled",
  "follow_ups_suggested",
  "follow_up_suggestion_tracked",
  "gmail_thread_summarized",
  // Progress
  "task_completed",
  "scheduling_proposal_created",
  "scheduling_proposal_accepted",
  "scheduling_proposal_rejected",
  // Activity (for DAU / WAU)
  "active_day",
  // Public homepage task list generator (no account); also its per-visitor rate limit.
  "public_task_plan",
  // The same generator, called by AI apps through the public MCP server (/api/mcp).
  "mcp_task_plan",
  // Monetization
  "upgrade_clicked",
  "checkout_started",
  "subscription_started",
  "subscription_cancelled",
] as const;

export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[number];

/** Events the browser may send through /api/analytics. Everything else is server-only. */
export const CLIENT_ANALYTICS_EVENTS: ReadonlySet<AnalyticsEventName> = new Set([
  "upgrade_clicked",
  "scheduling_proposal_rejected",
]);

export function isAnalyticsEventName(value: unknown): value is AnalyticsEventName {
  return typeof value === "string" && (ANALYTICS_EVENTS as readonly string[]).includes(value);
}

type TrackOptions = {
  projectId?: string | null;
  properties?: Record<string, unknown>;
};

/**
 * Record an event for an internal user id (User.id). Never throws: analytics must not
 * break the request that triggered it, including before the migration is applied.
 */
export async function track(userId: string | null | undefined, name: AnalyticsEventName, options: TrackOptions = {}) {
  try {
    const isInternal = userId ? await isInternalUser(userId) : false;
    await prisma.analyticsEvent.create({
      data: {
        userId: userId || null,
        name,
        projectId: options.projectId || null,
        properties: options.properties ? (options.properties as Prisma.InputJsonValue) : undefined,
        isInternal,
      },
    });
  } catch (error) {
    console.warn(`[analytics] failed to record ${name}:`, error instanceof Error ? error.message : error);
  }
}

/** Record an event only if this user has never had it (e.g. signup). */
export async function trackOnce(userId: string, name: AnalyticsEventName, options: TrackOptions = {}) {
  try {
    const existing = await prisma.analyticsEvent.findFirst({ where: { userId, name }, select: { id: true } });
    if (!existing) await track(userId, name, options);
  } catch (error) {
    console.warn(`[analytics] failed to record ${name}:`, error instanceof Error ? error.message : error);
  }
}

/** Record at most one active_day per user per UTC day; DAU/WAU are counted from these rows. */
export async function trackActiveDay(userId: string) {
  try {
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const existing = await prisma.analyticsEvent.findFirst({
      where: { userId, name: "active_day", createdAt: { gte: startOfDay } },
      select: { id: true },
    });
    if (!existing) await track(userId, "active_day");
  } catch (error) {
    console.warn("[analytics] failed to record active_day:", error instanceof Error ? error.message : error);
  }
}

/**
 * Run work after the response is sent. next/server's after() keeps a serverless function
 * alive until it finishes; outside a request (scripts) it throws, so fall back to a
 * plain background promise.
 */
export function runAfterResponse(task: () => Promise<unknown>) {
  try {
    after(task);
  } catch {
    void task().catch(() => undefined);
  }
}

const internalCache = new Map<string, { value: boolean; expires: number }>();

async function isInternalUser(userId: string) {
  const cached = internalCache.get(userId);
  if (cached && cached.expires > Date.now()) return cached.value;

  const user = await prisma.user
    .findUnique({ where: { id: userId }, select: { isInternal: true, clerkUserId: true } })
    .catch(() => null);
  const value = Boolean(user?.isInternal) || (user ? configuredInternalClerkIds().has(user.clerkUserId) : false);
  internalCache.set(userId, { value, expires: Date.now() + 5 * 60 * 1000 });
  return value;
}

function configuredInternalClerkIds() {
  // The same operator list the app already uses for internal-only pages.
  return new Set(
    (process.env.INTERNAL_OPERATOR_CLERK_USER_IDS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
  );
}
