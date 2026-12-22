import type { AutopilotStep, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { runAfterResponse, track } from "@/lib/analytics";

/**
 * The approval inbox: every decision waiting for the user in one place, and the work Mate-E is
 * doing in the background (the work queue).
 *
 * Decisions: recovery plans for goals stuck on a reply (with the follow-up already written), other
 * Autopilot fixes, changes the assistant proposed, replies Gmail found, and sent emails Gmail
 * spotted that may need a follow-up. Each is approved or declined here, through the same services
 * as everywhere else.
 * Work queue: drafts being written, background research jobs, emails scheduled to go out, and
 * replies Mate-E is watching for.
 */

const DAY_MS = 86_400_000;

export class InboxError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

type StepRow = AutopilotStep;

export type InboxStep = {
  id: string;
  kind: string;
  goalId: string;
  goalTitle: string;
  problem: string;
  title: string;
  detail: string | null;
  status: string;
  auto: boolean;
  /** A follow-up written for the user to read, change and send. */
  draft: { subject: string; message: string } | null;
  canSend: boolean;
  contactEmail: string | null;
  followUpId: string | null;
  steps: string[];
  sendError: string | null;
  createdAt: string;
};

export type InboxRecovery = {
  key: string;
  goalId: string;
  goalTitle: string;
  contactName: string;
  risk: string;
  riskLevel: string;
  /** Waiting for the user. */
  steps: InboxStep[];
  /** Being drafted right now. */
  working: InboxStep[];
  /** Already done for this plan. */
  done: InboxStep[];
};

const payloadOf = (value: Prisma.JsonValue) => ((value ?? {}) as Record<string, unknown>);
const text = (value: unknown) => (typeof value === "string" ? value : null);

function stepForInbox(step: StepRow, goalTitle: string): InboxStep {
  const payload = payloadOf(step.payload);
  const draft = payload.draft && typeof payload.draft === "object" ? (payload.draft as Record<string, unknown>) : null;
  return {
    id: step.id,
    kind: step.kind,
    goalId: step.goalId,
    goalTitle,
    problem: step.problem,
    title: step.title,
    detail: step.detail,
    status: step.status,
    auto: step.auto,
    draft: draft && typeof draft.message === "string" ? { subject: text(draft.subject) ?? "", message: draft.message } : null,
    canSend: payload.canSend === true,
    contactEmail: text(payload.contactEmail),
    followUpId: text(payload.followUpId),
    steps: Array.isArray(payload.steps) ? payload.steps.filter((item): item is string => typeof item === "string") : [],
    sendError: text(payload.sendError),
    createdAt: step.createdAt.toISOString(),
  };
}

export async function inboxView(userId: string, now = new Date()) {
  const week = new Date(now.getTime() - 7 * DAY_MS);
  const { pendingSuggestions } = await import("@/lib/gmailDiscovery");
  const { unseenGmailReplies } = await import("@/lib/followUps");
  const [steps, actions, suggestions, replies, jobs, emails, watching] = await Promise.all([
    prisma.autopilotStep.findMany({
      where: {
        userId,
        OR: [
          { status: { in: ["PROPOSED", "PREPARING", "DRAFTING"] } },
          // What a live recovery plan already did, for its "done" list.
          { recoveryKey: { not: null }, status: "APPLIED", resolvedAt: { gte: new Date(now.getTime() - 3 * DAY_MS) } },
        ],
      },
      orderBy: { createdAt: "asc" },
      take: 60,
    }),
    prisma.assistantAction.findMany({ where: { userId, status: "PROPOSED", createdAt: { gte: week } }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, tool: true, summary: true, createdAt: true } }),
    pendingSuggestions(userId).catch(() => []),
    unseenGmailReplies(userId, null).catch(() => []),
    prisma.agentJob.findMany({ where: { userId, status: { in: ["QUEUED", "RUNNING"] } }, orderBy: { createdAt: "asc" }, take: 10, select: { id: true, instruction: true, status: true, steps: true, createdAt: true } }),
    prisma.outgoingEmail.findMany({ where: { userId, status: "scheduled" }, orderBy: { sendAt: "asc" }, take: 10, select: { id: true, to: true, contactName: true, subject: true, sendAt: true } }),
    prisma.followUp.findMany({ where: { userId, deletedAt: null, status: "WAITING", task: { deletedAt: null } }, orderBy: { waitUntil: "asc" }, take: 20, select: { id: true, contactName: true, waitUntil: true, task: { select: { title: true } } } }),
  ]);

  // Only steps for goals that are still open.
  const goals = steps.length
    ? await prisma.planTask.findMany({ where: { userId, id: { in: [...new Set(steps.map((step) => step.goalId))] }, deletedAt: null, status: { not: "DONE" } }, select: { id: true, title: true } })
    : [];
  const titles = new Map(goals.map((goal) => [goal.id, goal.title]));
  const live = steps.filter((step) => titles.has(step.goalId));

  const recoveries = new Map<string, InboxRecovery>();
  const decisions: InboxStep[] = [];
  const working: InboxStep[] = [];
  for (const step of live) {
    const view = stepForInbox(step, titles.get(step.goalId)!);
    const busy = step.status === "PREPARING" || step.status === "DRAFTING";
    if (!step.recoveryKey) {
      if (busy) working.push(view);
      else if (step.status === "PROPOSED") decisions.push(view);
      continue;
    }
    const payload = payloadOf(step.payload);
    let plan = recoveries.get(step.recoveryKey);
    if (!plan) {
      plan = { key: step.recoveryKey, goalId: step.goalId, goalTitle: view.goalTitle, contactName: text(payload.contactName) ?? "them", risk: text(payload.risk) ?? "", riskLevel: text(payload.riskLevel) ?? "open", steps: [], working: [], done: [] };
      recoveries.set(step.recoveryKey, plan);
    }
    if (payload.lead === true && text(payload.risk)) {
      plan.risk = text(payload.risk)!;
      plan.riskLevel = text(payload.riskLevel) ?? plan.riskLevel;
    }
    if (busy) plan.working.push(view);
    else if (step.status === "PROPOSED") plan.steps.push(view);
    else plan.done.push(view);
  }
  // A plan with nothing left to decide or draft drops out of the inbox (its changes are on the Autopilot card).
  const openPlans = [...recoveries.values()].filter((plan) => plan.steps.length || plan.working.length);
  // The follow-up first: it's the step that gets the reply.
  for (const plan of openPlans) plan.steps.sort((a, b) => Number(b.kind === "nudge") - Number(a.kind === "nudge"));
  const recovering = new Set(openPlans.map((plan) => plan.key));

  const queue = [
    ...openPlans.flatMap((plan) => plan.working.map((step) => ({ id: step.id, type: "draft" as const, title: step.kind === "nudge" ? `Writing a follow-up to ${plan.contactName}` : `Finding work on \u201c${plan.goalTitle}\u201d that doesn't need ${plan.contactName}`, detail: plan.goalTitle, at: step.createdAt }))),
    ...working.map((step) => ({ id: step.id, type: "draft" as const, title: step.title, detail: step.goalTitle, at: step.createdAt })),
    ...jobs.map((job) => {
      const progress = Array.isArray(job.steps) ? (job.steps as Array<{ label?: unknown }>) : [];
      const last = progress.length ? progress[progress.length - 1]?.label : null;
      return { id: job.id, type: "research" as const, title: job.instruction.slice(0, 140), detail: job.status === "QUEUED" ? "Starting soon" : typeof last === "string" ? last : "Researching", at: job.createdAt.toISOString() };
    }),
    ...emails.map((email) => ({ id: email.id, type: "email" as const, title: `Email to ${email.contactName || email.to}`, detail: email.subject, at: email.sendAt.toISOString() })),
  ];

  return {
    recoveries: openPlans,
    decisions,
    actions: actions.map((action) => ({ id: action.id, tool: action.tool, summary: action.summary ?? action.tool, createdAt: action.createdAt.toISOString() })),
    suggestions,
    replies: replies.map((reply) => ({ id: reply.id, contactName: reply.contactName, goalTitle: reply.task.title, replyKind: reply.replyKind ?? null, replyNote: reply.replyNote ?? null })),
    queue,
    watching: watching.map((item) => ({ id: item.id, contactName: item.contactName, goalTitle: item.task.title, waitUntil: item.waitUntil.toISOString(), recovering: recovering.has(item.id) })),
  };
}

export type InboxView = Awaited<ReturnType<typeof inboxView>>;

async function claimNudge(userId: string, stepId: string) {
  const step = await prisma.autopilotStep.findFirst({ where: { id: stepId, userId, kind: "nudge" } });
  if (!step) throw new InboxError("That follow-up is gone.", 404);
  const claimed = await prisma.autopilotStep.updateMany({ where: { id: step.id, status: "PROPOSED" }, data: { status: "APPLYING" } });
  if (!claimed.count) throw new InboxError("That follow-up was already handled.", 409);
  const payload = payloadOf(step.payload);
  const followUpId = text(payload.followUpId);
  if (!followUpId) {
    await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "PROPOSED" } });
    throw new InboxError("That follow-up is gone.", 404);
  }
  return { step, payload, followUpId, name: text(payload.contactName) ?? "them" };
}

/** Send the written follow-up (as the user changed it) through Gmail. */
export async function sendFollowUp(userId: string, stepId: string, input: { subject?: unknown; body?: unknown; to?: unknown }) {
  const { step, payload, followUpId, name } = await claimNudge(userId, stepId);
  try {
    const { composeEmail } = await import("@/lib/outbox");
    await composeEmail(userId, { action: "send", followUpId, to: input.to || payload.contactEmail, subject: input.subject, body: input.body, checkBackDays: 3 });
  } catch (error) {
    await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "PROPOSED" } });
    throw error;
  }
  await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "APPLIED", resolvedAt: new Date(), title: `Sent a follow-up to ${name}`.slice(0, 200) } });
  runAfterResponse(() => track(userId, "inbox_decided", { properties: { kind: "nudge", decision: "sent" } }));
  return { message: `Sent. Mate-E is watching for ${name}'s reply.` };
}

/** The user sent it themselves (a text, a call, their own email): wait for the reply again. */
export async function followedUpElsewhere(userId: string, stepId: string) {
  const { step, followUpId, name } = await claimNudge(userId, stepId);
  try {
    const { resolveFollowUp } = await import("@/lib/followUps");
    await resolveFollowUp(userId, followUpId, "nudge", 3);
  } catch (error) {
    await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "PROPOSED" } });
    throw error;
  }
  await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "APPLIED", resolvedAt: new Date(), title: `You followed up with ${name}`.slice(0, 200) } });
  runAfterResponse(() => track(userId, "inbox_decided", { properties: { kind: "nudge", decision: "elsewhere" } }));
  return { message: `Noted. Mate-E is watching for ${name}'s reply.` };
}
