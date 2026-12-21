import "server-only";
import { prisma } from "@/lib/db";
import { track } from "@/lib/analytics";
import { GoogleApiError } from "@/lib/googleCalendar";
import { followUpThread, gmailAccess, GmailError, isAuthError, searchableEmail, sendGmailMessage } from "@/lib/gmail";

/**
 * Sending email through the user's Gmail (follow-up nudges and "Draft this" emails).
 * Mate-E sends only a message the user pressed Send on, now or at the time they picked.
 * Scheduled messages wait here; the body is deleted once the message is sent or canceled.
 * After a send Mate-E waits for the reply: it moves the follow-up's check-back date, or
 * starts a follow-up for the goal the email was written for.
 */

const ACTIVE_FOLLOW_UP = ["WAITING", "DUE"];
const PENDING = ["scheduled", "failed"];
const MAX_SCHEDULE_DAYS = 60;
const STUCK_SENDING_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

export class OutboxError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export type ComposeAction = "send" | "schedule";

export type ComposeInput = {
  action: ComposeAction;
  followUpId?: unknown;
  deckId?: unknown;
  to?: unknown;
  subject?: unknown;
  body?: unknown;
  sendAt?: unknown;
  checkBackDays?: unknown;
  contactName?: unknown;
  /** A new email written on the Do page, not tied to a follow-up or a capture. */
  standalone?: unknown;
};

export const pendingEmailSelect = {
  id: true, followUpId: true, deckId: true, to: true, subject: true, sendAt: true, status: true, lastError: true, checkBackDays: true, sentAt: true,
} as const;

type PendingRecord = { id: string; followUpId: string | null; deckId: string | null; to: string; subject: string; sendAt: Date; status: string; lastError: string | null; checkBackDays: number | null; sentAt: Date | null };

export function emailForClient(email: PendingRecord) {
  return {
    id: email.id,
    followUpId: email.followUpId,
    deckId: email.deckId,
    to: email.to,
    subject: email.subject,
    sendAt: email.sendAt.toISOString(),
    status: email.status,
    lastError: email.lastError,
    checkBackDays: email.checkBackDays,
    sentAt: email.sentAt?.toISOString() ?? null,
  };
}

/** Days to wait for a reply after sending: a whole number from 1 to 90, or null for "don't track". */
export function cleanCheckBackDays(value: unknown) {
  if (value === null || value === undefined || value === "" || value === false) return null;
  const days = Math.round(Number(value));
  if (!Number.isFinite(days) || days < 1 || days > 90) throw new OutboxError("Wait between 1 and 90 days for a reply.");
  return days;
}

/** When to send: a time from now up to 60 days ahead. Within a minute counts as now. */
export function cleanSendAt(value: unknown, now = new Date()) {
  if (typeof value !== "string" || !value) throw new OutboxError("Pick when to send it.");
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) throw new OutboxError("Pick a valid time.");
  if (at.getTime() < now.getTime() - 60_000) throw new OutboxError("Pick a time in the future.");
  if (at.getTime() > now.getTime() + MAX_SCHEDULE_DAYS * DAY_MS) throw new OutboxError(`Schedule it within ${MAX_SCHEDULE_DAYS} days.`);
  return at;
}

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.replace(/\r\n/g, "\n").trim().slice(0, max) : "";
}

async function sender(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { clerkUserId: true, gmailConnection: { select: { status: true } } } });
  if (!user?.clerkUserId) throw new OutboxError("Sign in to continue.", 401);
  if ((await gmailAccess(user.clerkUserId, userId)) !== "allowed") throw new OutboxError("Sending through Gmail isn't available for this account.", 403);
  const status = user.gmailConnection?.status;
  if (!status || status === "paused") throw new OutboxError("Connect Gmail first.", 409);
  if (status === "needs_auth") throw new OutboxError("Gmail needs your permission again. Reconnect it on the Do page.", 409);
  return user.clerkUserId;
}

/** What a message is for: a follow-up (nudge, in its thread) or a "Draft this" capture. */
async function messageContext(userId: string, input: ComposeInput) {
  if (typeof input.followUpId === "string" && input.followUpId) {
    const followUp = await prisma.followUp.findFirst({
      where: { id: input.followUpId, userId, deletedAt: null },
      select: { id: true, taskId: true, contactName: true, contactEmail: true, status: true },
    });
    if (!followUp) throw new OutboxError("Follow-up not found.", 404);
    const thread = await followUpThread(userId, followUp.id);
    return { followUpId: followUp.id, deckId: null, taskId: followUp.taskId, contactName: followUp.contactName, defaultTo: followUp.contactEmail, thread };
  }
  if (typeof input.deckId === "string" && input.deckId) {
    const deck = await prisma.deck.findFirst({ where: { id: input.deckId, userId }, select: { id: true, taskId: true } });
    if (!deck) throw new OutboxError("That draft no longer exists.", 404);
    const reply = deck.taskId ? await savedReplyThread(userId, deck.taskId, input) : null;
    return { followUpId: null, deckId: deck.id, taskId: deck.taskId, contactName: reply?.contactName ?? null, defaultTo: reply?.contactEmail ?? null, thread: reply?.thread ?? null };
  }
  if (input.standalone === true) {
    return { followUpId: null, deckId: null, taskId: null as string | null, contactName: text(input.contactName, 120) || null, defaultTo: null, thread: null };
  }
  throw new OutboxError("Nothing to send.");
}

/**
 * A reply saved to capture briefings still goes out in its thread: same goal, same person and the
 * thread's own subject. Anything else sent from a capture is a new email.
 */
async function savedReplyThread(userId: string, taskId: string, input: ComposeInput) {
  const to = searchableEmail(text(input.to, 200));
  const topic = (subject: string) => subject.replace(/^((re|fwd?|fw):\s*)+/i, "").trim().toLowerCase();
  const subject = text(input.subject, 200);
  if (!to || !/^re:/i.test(subject)) return null;
  const followUp = await prisma.followUp.findFirst({
    where: { userId, taskId, deletedAt: null, contactEmail: { equals: to, mode: "insensitive" } },
    orderBy: { createdAt: "desc" },
    select: { id: true, contactName: true, contactEmail: true },
  });
  const thread = followUp ? await followUpThread(userId, followUp.id) : null;
  return followUp && thread && topic(thread.subject) === topic(subject) ? { ...followUp, thread } : null;
}

/**
 * "Remind me if they don't reply" on a new email: a waiting goal in the current project
 * ("Hear back from Dana: Contract"), which the send then turns into a follow-up on its thread.
 */
export async function hearBackGoal(userId: string, contactName: string, subject: string) {
  const { getActiveWorkspaceProject } = await import("@/lib/activeWorkspaceProject");
  const { createTask } = await import("@/lib/tasks");
  const project = await getActiveWorkspaceProject(userId);
  const topic = subject.replace(/^(re|fwd?):\s*/i, "").trim();
  const title = `Hear back from ${contactName}${topic ? `: ${topic}` : ""}`.slice(0, 160);
  const task = await createTask(userId, project.id, { title, status: "WAITING" });
  return task.id;
}

/** True for a goal Mate-E made for a new email that was never sent (safe to remove on cancel). */
async function removeUnusedHearBackGoal(userId: string, taskId: string) {
  const followUps = await prisma.followUp.count({ where: { taskId, deletedAt: null } });
  if (followUps) return;
  await prisma.planTask.deleteMany({ where: { id: taskId, userId, status: "WAITING", title: { startsWith: "Hear back from " } } });
}

/**
 * "I sent it myself": the user sent it from Gmail or elsewhere. Wait for the reply the same way
 * as for an email sent from Mate-E: a waiting goal and a follow-up that reminds them.
 */
export async function trackSentElsewhere(userId: string, input: { to?: unknown; contactName?: unknown; subject?: unknown; checkBackDays?: unknown }) {
  const to = searchableEmail(text(input.to, 200));
  if (!to) throw new OutboxError("Add a valid email address.");
  const checkBackDays = cleanCheckBackDays(input.checkBackDays) ?? 3;
  const contactName = text(input.contactName, 120) || to;
  const taskId = await hearBackGoal(userId, contactName, text(input.subject, 200));
  try {
    const { createFollowUp } = await import("@/lib/followUps");
    const { followUp } = await createFollowUp(userId, { taskId, contactName, contactEmail: to, channel: "email", waitDays: checkBackDays, via: "email_sent" });
    void track(userId, "email_tracked", { properties: { checkBackDays } }).catch(() => undefined);
    return { followUp: { id: followUp.id, waitUntil: followUp.waitUntil.toISOString() } };
  } catch (error) {
    await prisma.planTask.deleteMany({ where: { id: taskId, userId } }).catch(() => undefined);
    throw error;
  }
}

/**
 * The user pressed Send or Schedule. Sending now happens before this
 * returns; a scheduled message goes out from the outbox cron.
 */
export async function composeEmail(userId: string, input: ComposeInput, now = new Date()) {
  const clerkUserId = await sender(userId);
  const context = await messageContext(userId, input);
  const to = searchableEmail(text(input.to, 200) || context.defaultTo);
  if (!to) throw new OutboxError("Add a valid email address to send to.");
  const body = text(input.body, 10_000);
  if (!body) throw new OutboxError("Write the message first.");
  // Replying in a thread keeps its "Re:" subject, so Gmail keeps the conversation together.
  const subject = (context.thread?.subject || text(input.subject, 200)).replace(/\n+/g, " ");
  if (!subject) throw new OutboxError("Add a subject.");
  const sameThread = Boolean(context.thread) && searchableEmail(context.defaultTo) === to;
  const threadId = sameThread ? context.thread!.threadId : null;
  const inReplyTo = sameThread ? context.thread!.inReplyTo : null;

  const checkBackDays = cleanCheckBackDays(input.checkBackDays);
  const sendAt = input.action === "schedule" ? cleanSendAt(input.sendAt, now) : now;
  const contactName = context.contactName ?? (text(input.contactName, 120) || to);
  const sendNow = sendAt.getTime() <= now.getTime() + 60_000;

  // One pending message per follow-up or draft: a new one replaces the old. New emails stand alone.
  if (context.followUpId || context.deckId) {
    const where = context.followUpId ? { userId, followUpId: context.followUpId } : { userId, deckId: context.deckId };
    await prisma.outgoingEmail.updateMany({ where: { ...where, status: { in: PENDING } }, data: { status: "canceled", body: null, lastError: "Replaced by a newer message." } });
  }
  const madeGoal = input.standalone === true && checkBackDays && !context.taskId;
  if (madeGoal) context.taskId = await hearBackGoal(userId, contactName, subject);
  const email = await prisma.outgoingEmail.create({
    data: {
      userId, followUpId: context.followUpId, deckId: context.deckId, taskId: context.taskId,
      to, subject, body, threadId, inReplyTo, sendAt, checkBackDays, contactName,
    },
    select: { id: true },
  });

  if (sendNow) {
    const result = await deliver(email.id, clerkUserId, now);
    if (!result.ok) {
      // A new email that didn't go out: nothing to wait for, and nothing left to retry later.
      if (input.standalone === true) {
        await prisma.outgoingEmail.updateMany({ where: { id: email.id, status: "failed" }, data: { status: "canceled", body: null } });
        if (madeGoal && context.taskId) await removeUnusedHearBackGoal(userId, context.taskId);
      }
      throw new OutboxError(result.error, result.status);
    }
    const saved = await prisma.outgoingEmail.findUniqueOrThrow({ where: { id: email.id }, select: pendingEmailSelect });
    return { action: "send" as const, email: emailForClient(saved), followUp: result.followUp };
  }

  // Scheduled: the follow-up isn't "due" while its nudge waits to go out.
  if (context.followUpId) {
    await prisma.followUp.updateMany({
      where: { id: context.followUpId, status: { in: ACTIVE_FOLLOW_UP } },
      data: { status: "WAITING", waitUntil: new Date(sendAt.getTime() + (checkBackDays ?? 3) * DAY_MS) },
    });
  }
  void track(userId, "email_scheduled", { properties: { kind: context.followUpId ? "follow_up" : "draft", hoursAhead: Math.round((sendAt.getTime() - now.getTime()) / 3_600_000) } }).catch(() => undefined);
  const saved = await prisma.outgoingEmail.findUniqueOrThrow({ where: { id: email.id }, select: pendingEmailSelect });
  return { action: "schedule" as const, email: emailForClient(saved) };
}

type DeliverResult =
  | { ok: true; followUp: { id: string; waitUntil: string } | null }
  | { ok: false; error: string; status: number };

/** Send one message (taking a lock so it can't go out twice), then start waiting for the reply. */
export async function deliver(id: string, clerkUserId: string | null, now = new Date()): Promise<DeliverResult> {
  const locked = await prisma.outgoingEmail.updateMany({ where: { id, status: { in: PENDING } }, data: { status: "sending", lastError: null } });
  if (!locked.count) return { ok: false, error: "That message was already sent or canceled.", status: 409 };
  const email = await prisma.outgoingEmail.findUniqueOrThrow({
    where: { id },
    select: { id: true, userId: true, followUpId: true, taskId: true, deckId: true, to: true, subject: true, body: true, threadId: true, inReplyTo: true, checkBackDays: true, contactName: true, user: { select: { clerkUserId: true } } },
  });
  const clerkId = clerkUserId ?? email.user.clerkUserId;
  try {
    if (!clerkId || (await gmailAccess(clerkId, email.userId)) !== "allowed") throw new GmailError("Sending through Gmail isn't available for this account.", 403);
    if (!email.body) throw new GmailError("The message is empty.");
    const sent = await sendGmailMessage(clerkId, { to: email.to, subject: email.subject, body: email.body, threadId: email.threadId, inReplyTo: email.inReplyTo });
    await prisma.outgoingEmail.update({ where: { id }, data: { status: "sent", sentAt: now, gmailMessageId: sent.messageId, threadId: sent.threadId, body: null } });
    const followUp = await afterSent({ ...email, threadId: sent.threadId }, now);
    void track(email.userId, "email_sent", { properties: { kind: email.followUpId ? "follow_up" : "draft", tracked: Boolean(followUp) } }).catch(() => undefined);
    return { ok: true, followUp };
  } catch (error) {
    const authProblem = isAuthError(error) || (error instanceof GmailError && error.status === 409);
    const message = error instanceof GmailError || error instanceof GoogleApiError ? error.message : "Gmail didn't respond.";
    await prisma.outgoingEmail.update({ where: { id }, data: { status: "failed", lastError: message.slice(0, 300) } });
    if (authProblem) await prisma.gmailConnection.updateMany({ where: { userId: email.userId }, data: { status: "needs_auth", lastError: message.slice(0, 300) } });
    if (!(error instanceof GmailError)) console.error("[Outbox] send failed:", message);
    return { ok: false, error: authProblem ? "Gmail needs your permission again. Reconnect it, then retry." : `Couldn't send: ${message}`, status: authProblem ? 409 : 502 };
  }
}

/** After a send: the follow-up waits again from now, or a new one starts for the goal. */
async function afterSent(
  email: { userId: string; followUpId: string | null; taskId: string | null; to: string; threadId: string | null; checkBackDays: number | null; contactName: string | null },
  now: Date
) {
  const waitUntil = new Date(now.getTime() + (email.checkBackDays ?? 3) * DAY_MS);
  if (email.followUpId) {
    const current = await prisma.followUp.findFirst({ where: { id: email.followUpId, userId: email.userId, deletedAt: null }, select: { taskId: true, gmailThreadId: true } });
    if (!current) return null;
    await prisma.followUp.update({
      where: { id: email.followUpId },
      data: { status: "WAITING", lastContactAt: now, waitUntil, nudgeCount: { increment: 1 }, gmailThreadId: email.threadId ?? current.gmailThreadId, repliedAt: null, replySource: null, replySeenAt: null },
    });
    await prisma.planTask.updateMany({ where: { id: current.taskId, userId: email.userId, status: { not: "DONE" } }, data: { status: "WAITING" } });
    return { id: email.followUpId, waitUntil: waitUntil.toISOString() };
  }
  if (!email.taskId || !email.checkBackDays) return null;
  try {
    const { createFollowUp } = await import("@/lib/followUps");
    const { followUp } = await createFollowUp(email.userId, {
      taskId: email.taskId, contactName: email.contactName || email.to, contactEmail: email.to, channel: "email", waitDays: email.checkBackDays, via: "email_sent",
    });
    if (email.threadId) await prisma.followUp.update({ where: { id: followUp.id }, data: { gmailThreadId: email.threadId, lastContactAt: now } });
    return { id: followUp.id, waitUntil: followUp.waitUntil.toISOString() };
  } catch (error) {
    // Sent either way; a full follow-up list or a deleted goal only skips the tracking.
    console.warn("[Outbox] couldn't start a follow-up:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Cancel a scheduled (or failed) message. A follow-up waiting on it is due again. */
export async function cancelEmail(userId: string, id: string, now = new Date()) {
  const email = await prisma.outgoingEmail.findFirst({ where: { id, userId }, select: { followUpId: true, deckId: true, taskId: true, status: true } });
  if (!email) throw new OutboxError("Message not found.", 404);
  const canceled = await prisma.outgoingEmail.updateMany({ where: { id, userId, status: { in: PENDING } }, data: { status: "canceled", body: null, lastError: null } });
  if (!canceled.count) throw new OutboxError(email.status === "sent" ? "That message was already sent." : "That message isn't waiting to be sent.", 409);
  // A new email that never went out leaves no "Hear back from …" goal behind.
  if (!email.followUpId && !email.deckId && email.taskId) await removeUnusedHearBackGoal(userId, email.taskId);
  if (email.followUpId) {
    await prisma.followUp.updateMany({ where: { id: email.followUpId, userId, status: { in: ACTIVE_FOLLOW_UP } }, data: { status: "DUE", waitUntil: now } });
  }
}

/** Retry a message that failed: send it now. */
export async function retryEmail(userId: string, id: string, now = new Date()) {
  const email = await prisma.outgoingEmail.findFirst({ where: { id, userId, status: "failed" }, select: { id: true } });
  if (!email) throw new OutboxError("That message isn't waiting to be retried.", 404);
  const clerkUserId = await sender(userId);
  const result = await deliver(email.id, clerkUserId, now);
  if (!result.ok) throw new OutboxError(result.error, result.status);
  return result;
}

/** Cancel pending messages for a follow-up that was closed (they replied, or the user dropped it). */
export async function cancelPendingForFollowUp(userId: string, followUpId: string, reason: string) {
  await prisma.outgoingEmail.updateMany({ where: { userId, followUpId, status: { in: PENDING } }, data: { status: "canceled", body: null, lastError: reason } });
}

/** Messages waiting to go out (or that failed) for these follow-ups, keyed by follow-up. */
export async function pendingForFollowUps(userId: string, followUpIds: string[]) {
  if (!followUpIds.length) return new Map<string, ReturnType<typeof emailForClient>>();
  const emails = await prisma.outgoingEmail.findMany({
    where: { userId, followUpId: { in: followUpIds }, status: { in: PENDING } },
    orderBy: { sendAt: "asc" },
    select: pendingEmailSelect,
  });
  return new Map(emails.map((email) => [email.followUpId!, emailForClient(email)]));
}

/** For a "Draft this" capture: its pending or last sent message, and who to send it to. */
export async function deckEmailState(userId: string, deckId: string) {
  const deck = await prisma.deck.findFirst({ where: { id: deckId, userId }, select: { id: true, taskId: true } });
  if (!deck) throw new OutboxError("That draft no longer exists.", 404);
  const [latest, followUp] = await Promise.all([
    prisma.outgoingEmail.findFirst({ where: { userId, deckId, status: { in: [...PENDING, "sent"] } }, orderBy: { createdAt: "desc" }, select: pendingEmailSelect }),
    deck.taskId
      ? prisma.followUp.findFirst({ where: { userId, taskId: deck.taskId, deletedAt: null, contactEmail: { not: null } }, orderBy: { createdAt: "desc" }, select: { contactName: true, contactEmail: true } })
      : null,
  ]);
  return {
    email: latest ? emailForClient(latest) : null,
    goalId: deck.taskId,
    suggestedTo: followUp?.contactEmail ?? null,
    contactName: followUp?.contactName ?? null,
  };
}

/** Cron: send what's due, within the time budget. A send interrupted mid-way is never retried blindly. */
export async function sendDueEmails(now = new Date(), budgetMs = 50_000) {
  await prisma.outgoingEmail.updateMany({
    where: { status: "sending", updatedAt: { lt: new Date(now.getTime() - STUCK_SENDING_MS) } },
    data: { status: "failed", lastError: "Sending was interrupted. Check your Gmail Sent folder before retrying." },
  });
  const due = await prisma.outgoingEmail.findMany({
    where: { status: "scheduled", sendAt: { lte: now } },
    orderBy: { sendAt: "asc" },
    take: 50,
    select: { id: true },
  });
  const started = Date.now();
  const results: string[] = [];
  for (const { id } of due) {
    if (Date.now() - started > budgetMs) break;
    const result = await deliver(id, null, now);
    results.push(result.ok ? "sent" : "failed");
  }
  return results;
}
