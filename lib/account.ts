import { prisma } from "@/lib/db";
import { getStripe } from "@/lib/stripe";

/**
 * Privacy controls (build guide, Feature 2): a full data export and account deletion.
 * Both are required before charging money.
 */

const EXPORT_LIMIT = 5000;

/** Everything Mate-E stores about a user, as one JSON-ready object. */
export async function exportUserData(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      createdAt: true,
      plan: true,
      stripeSubscriptionStatus: true,
      stripeCurrentPeriodEnd: true,
      betaTrialUsed: true,
      betaTrialStartedAt: true,
      betaTrialExpiresAt: true,
      dailyGoal: true,
      xp: true,
      studyStreak: true,
      activeProjectId: true,
    },
  });
  if (!user) return null;

  const where = { userId };
  const take = EXPORT_LIMIT;
  const [
    projects, tasks, events, availability, proposals, calendarShares, followUps, memories,
    assistantActions, scheduledInstructions, scheduledRuns, goals, decks, reasoningRuns, studentState, aiRuns, agentJobs, gmailConnection, outgoingEmails, followUpSuggestions, betaTester,
  ] = await Promise.all([
    prisma.workspaceProject.findMany({ where, orderBy: { createdAt: "asc" }, take }),
    prisma.planTask.findMany({ where, orderBy: { createdAt: "asc" }, take }),
    prisma.calendarEvent.findMany({ where, orderBy: { startsAt: "asc" }, take }),
    prisma.calendarAvailability.findUnique({ where }),
    prisma.calendarProposal.findMany({ where, orderBy: { createdAt: "asc" }, take }),
    prisma.calendarShare.findMany({ where, take }),
    prisma.followUp.findMany({ where, orderBy: { createdAt: "asc" }, take }),
    prisma.projectMemory.findMany({ where, orderBy: { createdAt: "asc" }, take }),
    prisma.assistantAction.findMany({ where, orderBy: { createdAt: "asc" }, take }),
    prisma.scheduledInstruction.findMany({ where, orderBy: { createdAt: "asc" }, take }),
    prisma.scheduledRun.findMany({ where, orderBy: { createdAt: "asc" }, take }),
    prisma.goal.findMany({ where, orderBy: { createdAt: "asc" }, take }),
    // Decks hold both flashcard decks and captures (briefings).
    prisma.deck.findMany({ where, orderBy: { createdAt: "asc" }, take, include: { cards: true } }),
    prisma.reasoningRun.findMany({ where, orderBy: { createdAt: "asc" }, take, include: { candidates: true } }),
    prisma.studentState.findUnique({ where }),
    prisma.aiRun.findMany({
      where,
      orderBy: { createdAt: "asc" },
      take,
      select: { createdAt: true, feature: true, trigger: true, model: true, inputTokens: true, outputTokens: true, ok: true, accepted: true, projectId: true },
    }),
    prisma.agentJob.findMany({
      where,
      orderBy: { createdAt: "asc" },
      take,
      select: { id: true, projectId: true, goalId: true, instruction: true, status: true, summary: true, deckId: true, proposals: true, steps: true, createdAt: true, finishedAt: true },
    }),
    prisma.gmailConnection.findUnique({ where, select: { account: true, status: true, lastCheckedAt: true, discoverSentMail: true, notifyReplies: true, createdAt: true } }),
    prisma.outgoingEmail.findMany({
      where,
      orderBy: { createdAt: "asc" },
      take,
      select: { to: true, subject: true, body: true, status: true, sendAt: true, sentAt: true, followUpId: true, deckId: true, createdAt: true },
    }),
    prisma.followUpSuggestion.findMany({
      where: { userId, status: { not: "skipped" } },
      orderBy: { createdAt: "asc" },
      take,
      select: { contactName: true, contactEmail: true, subject: true, reason: true, sentAt: true, status: true, createdAt: true },
    }),
    prisma.betaTester.findMany({ where, select: { email: true, createdAt: true, approvedAt: true, startedAt: true, promoCode: true } }),
  ]);

  return {
    format: "mate-e-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    note: `Lists are capped at ${EXPORT_LIMIT} items each. Deleted items you can still restore are included with deletedAt set.`,
    account: user,
    projects,
    tasks,
    calendar: { events, availability, proposals, shares: calendarShares },
    followUps,
    memory: memories,
    assistantActions,
    scheduledInstructions,
    scheduledResults: scheduledRuns,
    goals,
    decksAndCaptures: decks,
    boardsAndReasoningRuns: reasoningRuns,
    studyState: studentState,
    aiUsage: aiRuns,
    backgroundJobs: agentJobs,
    gmail: gmailConnection,
    emailsSentFromMateE: outgoingEmails,
    followUpSuggestions,
    betaProgram: betaTester,
  };
}

/** Uploaded images referenced from the user's captures and boards (Vercel Blob URLs). */
async function userBlobUrls(userId: string) {
  const pattern = /https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/[^\s"'<>)\\]+/gi;
  const urls = new Set<string>();
  const cards = await prisma.card.findMany({ where: { deck: { userId } }, select: { question: true, answer: true }, take: 20_000 });
  for (const card of cards) for (const match of `${card.question} ${card.answer}`.match(pattern) ?? []) urls.add(match);
  const runs = await prisma.reasoningRun.findMany({ where: { userId }, select: { metadata: true }, take: 20_000 });
  for (const run of runs) for (const match of JSON.stringify(run.metadata ?? "").match(pattern) ?? []) urls.add(match);
  return [...urls];
}

export type DeletionReport = { subscriptionCancelled: boolean; blobsDeleted: number; warnings: string[] };

/**
 * Delete the account: cancel any Stripe subscription, delete uploaded images, then the user
 * row (every table cascades from it). The caller deletes the Clerk sign-in afterwards.
 */
export async function deleteUserData(userId: string): Promise<DeletionReport> {
  const report: DeletionReport = { subscriptionCancelled: false, blobsDeleted: 0, warnings: [] };
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { stripeSubscriptionId: true, stripeSubscriptionStatus: true },
  });
  if (!user) return report;

  // Stop billing first: if this fails we stop, so nobody is charged for a deleted account.
  const status = user.stripeSubscriptionStatus ?? "";
  if (user.stripeSubscriptionId && !["canceled", "incomplete_expired"].includes(status)) {
    if (!String(process.env.STRIPE_SECRET_KEY || "").trim()) throw new Error("Billing is not configured, so the subscription could not be cancelled.");
    try {
      await getStripe().subscriptions.cancel(user.stripeSubscriptionId);
      report.subscriptionCancelled = true;
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code !== "resource_missing") throw new Error("Your subscription could not be cancelled, so nothing was deleted. Please try again.");
    }
  }

  if (process.env.BLOB_READ_WRITE_TOKEN) {
    try {
      const urls = await userBlobUrls(userId);
      if (urls.length) {
        const { del } = await import("@vercel/blob");
        const { blobToken } = await import("@/lib/blobToken");
        for (let index = 0; index < urls.length; index += 100) await del(urls.slice(index, index + 100), { token: blobToken() });
        report.blobsDeleted = urls.length;
      }
    } catch (error) {
      console.warn("[account] blob cleanup failed:", error instanceof Error ? error.message : error);
      report.warnings.push("Some uploaded images could not be removed; they are no longer linked to any account.");
    }
  }

  await prisma.user.delete({ where: { id: userId } });
  return report;
}
