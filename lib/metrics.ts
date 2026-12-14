import "server-only";
import { prisma } from "@/lib/db";
import { hasPremiumAccess } from "@/lib/billing";
import { getPlans } from "@/lib/entitlements";

/**
 * Product metrics for the team (build guide: instrumentation, each feature's "Done when",
 * and the weekly AI-cost check). Everything excludes internal accounts (User.isInternal /
 * AnalyticsEvent.isInternal). Read-only; computed on request.
 */

const DAY = 86_400_000;
const MAX_ROWS = 20_000;

export type Gate = {
  feature: string;
  target: string;
  value: number | null;
  /** Display string for the value. */
  display: string;
  sample: string;
  met: boolean | null;
};

export type Metrics = Awaited<ReturnType<typeof computeMetrics>>;

const pct = (part: number, whole: number) => (whole ? part / whole : null);
const fmtPct = (value: number | null) => (value === null ? "No data" : `${Math.round(value * 100)}%`);

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function distinctUsers(names: string[] | null, since: Date, until?: Date) {
  const rows = await prisma.analyticsEvent.groupBy({
    by: ["userId"],
    where: { isInternal: false, userId: { not: null }, createdAt: { gte: since, ...(until ? { lt: until } : {}) }, ...(names ? { name: { in: names } } : {}) },
  });
  return rows.length;
}

async function eventCounts(names: string[], since: Date) {
  const rows = await prisma.analyticsEvent.groupBy({
    by: ["name"],
    where: { isInternal: false, name: { in: names }, createdAt: { gte: since } },
    _count: { _all: true },
  });
  const users = await prisma.analyticsEvent.groupBy({
    by: ["name", "userId"],
    where: { isInternal: false, name: { in: names }, createdAt: { gte: since }, userId: { not: null } },
  });
  return Object.fromEntries(
    names.map((name) => [name, { events: rows.find((row) => row.name === name)?._count._all ?? 0, users: users.filter((row) => row.name === name).length }])
  ) as Record<string, { events: number; users: number }>;
}

export async function computeMetrics(now = new Date()) {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const week = new Date(now.getTime() - 7 * DAY);
  const month = new Date(now.getTime() - 28 * DAY);

  // --- Users and activity
  const [totalUsers, dau, wau, mau, signups7, signups28] = await Promise.all([
    prisma.user.count({ where: { isInternal: false } }),
    distinctUsers(null, today),
    distinctUsers(null, week),
    distinctUsers(null, month),
    prisma.analyticsEvent.count({ where: { isInternal: false, name: "signup", createdAt: { gte: week } } }),
    prisma.analyticsEvent.findMany({ where: { isInternal: false, name: "signup", createdAt: { gte: month } }, select: { userId: true, createdAt: true }, take: MAX_ROWS }),
  ]);

  // Activation: new users who created a task within a day of signing up.
  const signupUsers = signups28.map((row) => row.userId).filter((id): id is string => Boolean(id));
  const firstTasks = signupUsers.length
    ? await prisma.analyticsEvent.groupBy({ by: ["userId"], where: { name: "task_created", userId: { in: signupUsers } }, _min: { createdAt: true } })
    : [];
  const firstTaskAt = new Map(firstTasks.map((row) => [row.userId, row._min.createdAt]));
  const activated = signups28.filter((row) => {
    const first = row.userId ? firstTaskAt.get(row.userId) : null;
    return first && first.getTime() - row.createdAt.getTime() <= DAY;
  }).length;

  // --- Paying users and the upgrade funnel
  const premiumCandidates = await prisma.user.findMany({
    where: { isInternal: false, OR: [{ plan: "PREMIUM" }, { stripeSubscriptionStatus: { not: null } }] },
    select: { id: true, plan: true, stripeSubscriptionStatus: true, stripeCurrentPeriodEnd: true },
  });
  const payingIds = premiumCandidates
    .filter((user) => user.plan === "PREMIUM" || hasPremiumAccess(user.stripeSubscriptionStatus, user.stripeCurrentPeriodEnd))
    .map((user) => user.id);
  const funnel = await eventCounts(["upgrade_clicked", "checkout_started", "subscription_started", "subscription_cancelled"], month);

  // --- AI usage and cost (last 7 days)
  const runs = await prisma.aiRun.findMany({
    where: { createdAt: { gte: week }, OR: [{ userId: null }, { user: { isInternal: false } }] },
    select: { userId: true, feature: true, trigger: true, ok: true, accepted: true, costUsd: true },
    take: MAX_ROWS,
  });
  const paying = new Set(payingIds);
  const cost = (filter: (run: (typeof runs)[number]) => boolean) => runs.filter(filter).reduce((sum, run) => sum + Number(run.costUsd ?? 0), 0);
  const totalCost = cost(() => true);
  const payingCost = cost((run) => Boolean(run.userId && paying.has(run.userId)));
  const freeUsersWithRuns = new Set(runs.filter((run) => run.userId && !paying.has(run.userId)).map((run) => run.userId)).size;
  const freeCost = cost((run) => Boolean(run.userId && !paying.has(run.userId)));
  const plans = await getPlans();
  const priceCents = plans.premium.priceCents;
  const weeklyPrice = priceCents ? (priceCents / 100) * (12 / 52) : null;
  const costPerPayingUser = payingIds.length ? payingCost / payingIds.length : null;
  const costShare = costPerPayingUser !== null && weeklyPrice ? costPerPayingUser / weeklyPrice : null;
  const judged = runs.filter((run) => run.accepted !== null);
  const byFeature = Object.entries(
    runs.reduce<Record<string, { runs: number; failed: number; cost: number }>>((acc, run) => {
      const item = (acc[run.feature] ??= { runs: 0, failed: 0, cost: 0 });
      item.runs++;
      if (!run.ok) item.failed++;
      item.cost += Number(run.costUsd ?? 0);
      return acc;
    }, {})
  ).sort((a, b) => b[1].cost - a[1].cost || b[1].runs - a[1].runs);
  const aiRequests = await prisma.analyticsEvent.count({ where: { isInternal: false, name: "ai_request", createdAt: { gte: week } } });

  // --- "Done when" gates (last 28 days)
  const gates: Gate[] = [];

  // Feature 1: goal to accepted task list in under 2 minutes.
  const accepts = await prisma.analyticsEvent.findMany({
    where: { isInternal: false, name: "ai_output_accepted", createdAt: { gte: month }, properties: { path: ["tool"], equals: "apply_plan" } },
    select: { userId: true, createdAt: true },
    take: 2000,
  });
  const planRuns = accepts.length
    ? await prisma.aiRun.findMany({
        where: { feature: "plan_builder", userId: { in: [...new Set(accepts.map((row) => row.userId).filter((id): id is string => Boolean(id)))] }, createdAt: { gte: new Date(month.getTime() - DAY) } },
        select: { userId: true, createdAt: true },
        orderBy: { createdAt: "asc" },
        take: MAX_ROWS,
      })
    : [];
  const planMinutes = accepts
    .map((accept) => {
      const before = planRuns.filter((run) => run.userId === accept.userId && run.createdAt <= accept.createdAt).at(-1);
      return before ? (accept.createdAt.getTime() - before.createdAt.getTime()) / 60_000 : null;
    })
    .filter((value): value is number => value !== null && value < 24 * 60);
  const planMedian = median(planMinutes);
  gates.push({
    feature: "Plans",
    target: "Goal to accepted task list in under 2 minutes (median)",
    value: planMedian,
    display: planMedian === null ? "No data" : `${planMedian.toFixed(1)} min`,
    sample: `${planMinutes.length} accepted plans`,
    met: planMedian === null ? null : planMedian < 2,
  });

  // Feature 3: briefings opened, and acted on when opened.
  const briefings = await prisma.scheduledRun.findMany({
    where: { kind: "briefing", status: "READY", createdAt: { gte: month }, user: { isInternal: false } },
    select: { openedAt: true, clickedAt: true },
    take: MAX_ROWS,
  });
  const opened = briefings.filter((run) => run.openedAt || run.clickedAt);
  const openRate = pct(opened.length, briefings.length);
  const actRate = pct(opened.filter((run) => run.clickedAt).length, opened.length);
  gates.push({ feature: "Briefing", target: "At least 40% of briefings opened", value: openRate, display: fmtPct(openRate), sample: `${briefings.length} briefings`, met: openRate === null ? null : openRate >= 0.4 });
  gates.push({ feature: "Briefing", target: "An item acted on in opened briefings (aim: most)", value: actRate, display: fmtPct(actRate), sample: `${opened.length} opened`, met: actRate === null ? null : actRate >= 0.5 });

  // Feature 4: scheduling proposals accepted rather than rejected.
  const scheduling = await eventCounts(["scheduling_proposal_accepted", "scheduling_proposal_rejected"], month);
  const decided = scheduling.scheduling_proposal_accepted.events + scheduling.scheduling_proposal_rejected.events;
  const acceptRate = pct(scheduling.scheduling_proposal_accepted.events, decided);
  gates.push({ feature: "Scheduling", target: "Proposals accepted (conflicts are blocked in code)", value: acceptRate, display: fmtPct(acceptRate), sample: `${decided} decided`, met: acceptRate === null ? null : acceptRate >= 0.5 });

  // Feature 5: at least a quarter of surfaced follow-ups end with a reply.
  const closed = await prisma.followUp.findMany({
    where: { status: { in: ["REPLIED", "DROPPED"] }, updatedAt: { gte: month }, user: { isInternal: false } },
    select: { status: true, replySource: true },
    take: MAX_ROWS,
  });
  const replied = closed.filter((item) => item.status === "REPLIED");
  const replyRate = pct(replied.length, closed.length);
  gates.push({
    feature: "Follow-ups",
    target: "At least 25% of closed follow-ups got a reply",
    value: replyRate,
    display: fmtPct(replyRate),
    sample: `${closed.length} closed, ${replied.filter((item) => item.replySource === "gmail").length} replies found in Gmail`,
    met: replyRate === null ? null : replyRate >= 0.25,
  });

  // Feature 6: users with an active goal open at least 2 of every 4 weekly reviews.
  const reviews = await prisma.scheduledRun.findMany({
    where: { kind: "weekly_review", status: "READY", createdAt: { gte: month }, user: { isInternal: false } },
    select: { userId: true, openedAt: true, clickedAt: true },
    take: MAX_ROWS,
  });
  const perUser = new Map<string, { sent: number; opened: number }>();
  for (const review of reviews) {
    const item = perUser.get(review.userId) ?? { sent: 0, opened: 0 };
    item.sent++;
    if (review.openedAt || review.clickedAt) item.opened++;
    perUser.set(review.userId, item);
  }
  const reviewUsers = [...perUser.values()];
  const reviewRate = pct(reviewUsers.filter((item) => item.opened * 2 >= item.sent).length, reviewUsers.length);
  gates.push({ feature: "Goals", target: "Users open at least half their weekly reviews", value: reviewRate, display: fmtPct(reviewRate), sample: `${reviewUsers.length} users, ${reviews.length} reviews`, met: reviewRate === null ? null : reviewRate >= 0.5 });

  // Assistant: AI output accepted (applied and not undone, or approved).
  const acceptance = pct(judged.filter((run) => run.accepted).length, judged.length);
  gates.push({ feature: "Assistant", target: "AI output accepted (aim: most)", value: acceptance, display: fmtPct(acceptance), sample: `${judged.length} judged runs (7 days)`, met: acceptance === null ? null : acceptance >= 0.5 });

  // --- Feature usage (last 28 days)
  const usageNames = [
    "project_created", "task_created", "task_completed", "goal_created", "follow_up_created", "follow_up_auto_replied",
    "scheduled_instruction_created", "document_drafted", "web_research", "agent_job_started", "gmail_connected", "gmail_draft_saved",
    "briefing_action", "memory_edited", "assistant_action_undone",
  ];
  const usage = await eventCounts(usageNames, month);

  return {
    generatedAt: now.toISOString(),
    users: { total: totalUsers, dau, wau, mau, signups7, signups28: signups28.length, activated, activationRate: pct(activated, signups28.length), paying: payingIds.length },
    funnel,
    ai: {
      requests: aiRequests,
      runs: runs.length,
      failed: runs.filter((run) => !run.ok).length,
      background: runs.filter((run) => run.trigger !== "chat").length,
      totalCost,
      payingCost,
      freeCost,
      freeUsersWithRuns,
      costPerPayingUser,
      weeklyPrice,
      costShare,
      costAlert: costShare !== null && costShare >= 0.3,
      byFeature: byFeature.slice(0, 12).map(([feature, item]) => ({ feature, ...item })),
    },
    gates,
    usage: usageNames.map((name) => ({ name, ...usage[name] })),
  };
}
