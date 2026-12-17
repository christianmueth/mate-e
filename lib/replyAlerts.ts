import { prisma } from "@/lib/db";
import { track } from "@/lib/analytics";
import { threadUrl, userTimeZone } from "@/lib/gmail";
import { signLink } from "@/lib/scheduledRuns";
import { getAppUrl } from "@/lib/stripe";

/**
 * Reply alerts: an email to the user when someone they're waiting on writes back.
 *
 * - Worth an alert: they answered, asked the user for something, replied, or said when they'll
 *   answer. Out-of-office replies and unrelated mail only move the check-back date in Mate-E.
 * - Each reply is announced once (FollowUp.replyNotifiedAt). Replies found while the user was
 *   looking at Mate-E are marked as told when found (applyReplyInsight), so they never get an
 *   email about something already on their screen, nor about a reply they already dealt with.
 * - Only replies from the last ALERT_WINDOW_MS: connecting Gmail never sends a backlog.
 * - One email per check, listing every new reply, so a busy morning is one message.
 * - Quiet hours (QUIET_FROM to QUIET_UNTIL in the user's time zone): held, then sent on the
 *   first check after QUIET_UNTIL.
 * - On by default once Gmail is connected; GmailConnection.notifyReplies turns it off (Do page,
 *   or the link in every alert).
 */

export const ALERT_KINDS = ["resolved", "action", "reply", "waiting"] as const;
const ALERT_WINDOW_MS = 48 * 3_600_000;
const QUIET_FROM = 21;
const QUIET_UNTIL = 7;
const MAX_ITEMS = 8;

export type ReplyAlertOutcome = "sent" | "none" | "quiet" | "off" | "unconfigured" | "no_address" | "failed";

type AlertItem = {
  id: string;
  contactName: string;
  replyKind: string | null;
  replyNote: string | null;
  expectedBy: Date | null;
  gmailThreadId: string | null;
  task: { title: string };
};

/** Follow-ups whose latest reply hasn't been announced yet. */
export function pendingAlertWhere(userId: string, now: Date) {
  return {
    userId,
    deletedAt: null,
    replyNotifiedAt: null,
    replyKind: { in: [...ALERT_KINDS] },
    replyCheckedThrough: { gte: new Date(now.getTime() - ALERT_WINDOW_MS) },
    task: { deletedAt: null },
    OR: [
      // An answer that closed the follow-up, which the user hasn't looked at yet.
      { status: "REPLIED", replySource: "gmail", replySeenAt: null },
      // "I'll get back to you by …": still waiting, with a new date.
      { status: { in: ["WAITING", "DUE"] }, replyKind: "waiting" },
    ],
  };
}

export function localHour(timeZone: string, now: Date) {
  try {
    const hour = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now);
    return Number(hour) % 24;
  } catch {
    return now.getUTCHours();
  }
}

export function isQuietHour(timeZone: string, now: Date) {
  const hour = localHour(timeZone, now);
  return hour >= QUIET_FROM || hour < QUIET_UNTIL;
}

export function replyAlertsOffUrl(userId: string) {
  const token = signLink("reply-alerts-off", userId);
  return token ? `${getAppUrl().replace(/\/$/, "")}/api/gmail/reply-alerts/unsubscribe?u=${encodeURIComponent(userId)}&t=${token}` : null;
}

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

function formatDay(date: Date, timeZone: string) {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(date);
  } catch {
    return date.toDateString();
  }
}

export function kindLabel(item: Pick<AlertItem, "replyKind" | "expectedBy">, timeZone: string) {
  switch (item.replyKind) {
    case "resolved":
      return "Answered: this may settle it";
    case "action":
      return "Asked you for something";
    case "waiting":
      return item.expectedBy ? `Will get back to you by ${formatDay(item.expectedBy, timeZone)}` : "Will get back to you";
    default:
      return "Replied";
  }
}

export function alertSubject(items: AlertItem[], timeZone: string) {
  if (items.length > 1) return `${items.length} updates from people you're waiting on`;
  const [item] = items;
  if (item.replyKind === "waiting") {
    return item.expectedBy ? `${item.contactName} will get back to you by ${formatDay(item.expectedBy, timeZone)}` : `${item.contactName} will get back to you`;
  }
  if (item.replyKind === "action") return `${item.contactName} replied and needs something: ${item.task.title}`;
  return `${item.contactName} replied: ${item.task.title}`;
}

export function alertHtml(items: AlertItem[], input: { timeZone: string; account: string | null; doUrl: string; offUrl: string | null }) {
  const rows = items.map((item) => {
    const gmailLink = item.gmailThreadId ? threadUrl(item.gmailThreadId, input.account) : null;
    return `<div style="border:1px solid #e2e8f0;border-radius:16px;padding:14px 16px;margin:0 0 10px;background:#fff">
      <p style="margin:0;font-size:12px;font-weight:600;color:#4338ca">${escape(kindLabel(item, input.timeZone))}</p>
      <p style="margin:4px 0 0;font-size:15px;font-weight:600">${escape(item.contactName)} · <span style="font-weight:400;color:#475569">${escape(item.task.title)}</span></p>
      ${item.replyNote ? `<p style="margin:6px 0 0;font-size:14px;line-height:1.5;color:#334155">${escape(item.replyNote)}</p>` : ""}
      ${gmailLink ? `<p style="margin:8px 0 0;font-size:13px"><a href="${escape(gmailLink)}" style="color:#0e7490">Open in Gmail</a></p>` : ""}
    </div>`;
  }).join("");
  return `<!doctype html><html><body style="margin:0;background:#f8fafc;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
    <div style="max-width:560px;margin:0 auto;padding:24px">
      <p style="margin:0 0 4px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#4338ca;font-weight:600">Waiting on</p>
      <h1 style="margin:0 0 14px;font-size:20px">${escape(alertSubject(items, input.timeZone))}</h1>
      ${rows}
      <a href="${escape(input.doUrl)}" style="display:inline-block;margin-top:6px;padding:10px 16px;border-radius:999px;background:#0f172a;color:#fff;text-decoration:none;font-size:14px">See it in Mate-E</a>
      <p style="margin:18px 0 0;font-size:12px;color:#64748b">You get this because Mate-E watches Gmail for replies from people you're waiting on. Nothing was sent on your behalf.${input.offUrl ? ` <a href="${escape(input.offUrl)}" style="color:#64748b">Turn off reply alerts</a>.` : ""}</p>
    </div></body></html>`;
}

type AlertMail = { to: string; subject: string; html: string; headers?: Record<string, string> };
type AlertDeps = {
  /** The user's sign-in email, or null when unknown. */
  addressOf: (clerkUserId: string) => Promise<string | null>;
  /** Sends one email; throws when it couldn't. */
  send: (mail: AlertMail) => Promise<void>;
  configured: () => boolean;
};

const defaultDeps: AlertDeps = {
  configured: () => Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL),
  async addressOf(clerkUserId) {
    const { clerkClient } = await import("@clerk/nextjs/server");
    const user = await (await clerkClient()).users.getUser(clerkUserId).catch(() => null);
    return user?.emailAddresses.find((address) => address.id === user.primaryEmailAddressId)?.emailAddress ?? user?.emailAddresses[0]?.emailAddress ?? null;
  },
  async send(mail) {
    const { Resend } = await import("resend");
    const response = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: process.env.RESEND_FROM_EMAIL!, ...mail });
    if (response.error) throw new Error(response.error.message);
  },
};

/** Email the user about replies they haven't been told about. Runs after each scheduled Gmail check. */
export async function sendReplyAlerts(userId: string, now = new Date(), deps: AlertDeps = defaultDeps): Promise<ReplyAlertOutcome> {
  const connection = await prisma.gmailConnection.findUnique({ where: { userId }, select: { notifyReplies: true, account: true, status: true } });
  if (!connection || !connection.notifyReplies || connection.status === "paused") return "off";
  const items = await prisma.followUp.findMany({
    where: pendingAlertWhere(userId, now),
    orderBy: { replyCheckedThrough: "desc" },
    take: MAX_ITEMS,
    select: { id: true, contactName: true, replyKind: true, replyNote: true, expectedBy: true, gmailThreadId: true, task: { select: { title: true } } },
  });
  if (!items.length) return "none";

  const timeZone = await userTimeZone(userId);
  if (isQuietHour(timeZone, now)) return "quiet";

  if (!deps.configured()) return "unconfigured";
  const owner = await prisma.user.findUnique({ where: { id: userId }, select: { clerkUserId: true } });
  const to = owner?.clerkUserId ? await deps.addressOf(owner.clerkUserId) : null;
  if (!to) return "no_address";

  // Claim first, so two overlapping checks can't both send; released again if the send fails.
  const ids = items.map((item) => item.id);
  const claimed = await prisma.followUp.updateMany({ where: { id: { in: ids }, replyNotifiedAt: null }, data: { replyNotifiedAt: now } });
  if (!claimed.count) return "none";

  const base = getAppUrl().replace(/\/$/, "");
  const offUrl = replyAlertsOffUrl(userId);
  try {
    await deps.send({
      to,
      subject: alertSubject(items, timeZone),
      html: alertHtml(items, { timeZone, account: connection.account, doUrl: `${base}/do#follow-ups-heading`, offUrl }),
      headers: offUrl ? { "List-Unsubscribe": `<${offUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined,
    });
  } catch (error) {
    console.error("[replyAlerts] send failed:", error instanceof Error ? error.message : error);
    await prisma.followUp.updateMany({ where: { id: { in: ids }, replyNotifiedAt: now }, data: { replyNotifiedAt: null } }).catch(() => undefined);
    return "failed";
  }
  void track(userId, "reply_alert_sent", { properties: { count: items.length } }).catch(() => undefined);
  return "sent";
}

/** Turn reply alerts on or off (Do page, or the link in an alert). */
export async function setReplyAlerts(userId: string, enabled: boolean) {
  await prisma.gmailConnection.updateMany({ where: { userId }, data: { notifyReplies: enabled } });
  void track(userId, "reply_alerts_toggled", { properties: { enabled } }).catch(() => undefined);
  return { alerts: enabled };
}

/** How many replies are waiting to be looked at in Mate-E (the badge in the top bar). */
export async function unseenReplyCount(userId: string) {
  return prisma.followUp.count({ where: unseenReplyWhere(userId) });
}

function unseenReplyWhere(userId: string) {
  return {
    userId, deletedAt: null, status: "REPLIED", replySource: "gmail", replySeenAt: null,
    repliedAt: { gte: new Date(Date.now() - 14 * 86_400_000) },
    task: { deletedAt: null },
  };
}

/** The newest unseen replies, for the in-app notice ("Dana replied about …"). */
export async function latestUnseenReplies(userId: string, take = 5) {
  const items = await prisma.followUp.findMany({
    where: unseenReplyWhere(userId),
    orderBy: { repliedAt: "desc" },
    take,
    select: { id: true, contactName: true, replyKind: true, task: { select: { title: true } } },
  });
  return items.map((item) => ({ id: item.id, contactName: item.contactName, kind: item.replyKind, taskTitle: item.task.title }));
}
