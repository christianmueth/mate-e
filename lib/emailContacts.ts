import "server-only";
import { prisma } from "@/lib/db";
import { googleAccessToken } from "@/lib/googleCalendar";
import { GMAIL_READONLY_SCOPE } from "@/lib/googleScopes";
import { gmailAccess, gmailRequest, searchableEmail } from "@/lib/gmail";
import { matchesContact, type EmailContact } from "@/lib/contactMatch";

/**
 * Suggestions for the "To" box: people the user emails (from Gmail's recent sent and received
 * mail, when Gmail is connected) and people Mate-E already knows (follow-ups, sent emails).
 * Only names and addresses leave the server, never message text.
 */

const SENT_SAMPLE = 60;
const RECEIVED_SAMPLE = 30;
const SEARCH_SAMPLE = 10;
const MAX_CONTACTS = 200;
const CONCURRENCY = 10;
const MACHINE = /^(no-?reply|do-?not-?reply|notifications?|notify|mailer-daemon|postmaster|bounces?|newsletters?|news|updates?|alerts?|marketing|info|support|billing|receipts?|calendar-notification)([@+._-]|$)/i;

/** Addresses in a To/Cc/From header, with display names: `Dana Lee <dana@x.com>, "Lee, Sam" <sam@y.com>, z@w.com`. */
export function parseAddressList(value: string): EmailContact[] {
  const out: EmailContact[] = [];
  for (const part of value.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
    const match = part.match(/^\s*(?:"?([^"<]*?)"?\s*)?<([^>]+)>\s*$/);
    const email = searchableEmail(match ? match[2] : part);
    if (!email) continue;
    let name = (match?.[1] ?? "").replace(/\\(.)/g, "$1").trim() || null;
    if (name && (name.includes("@") || name.toLowerCase() === email)) name = null;
    // "Lee, Sam" → "Sam Lee"
    if (name && /^[^,]+,\s*[^,]+$/.test(name)) name = name.split(/,\s*/).reverse().join(" ");
    out.push({ email, name: name ? name.slice(0, 120) : null });
  }
  return out;
}

class Tally {
  private readonly people = new Map<string, { email: string; name: string | null; score: number }>();

  constructor(private readonly own: Set<string>) {}

  add(contact: EmailContact, weight: number) {
    if (this.own.has(contact.email) || MACHINE.test(contact.email)) return;
    const current = this.people.get(contact.email);
    if (current) {
      current.score += weight;
      if (!current.name && contact.name) current.name = contact.name;
    } else {
      this.people.set(contact.email, { ...contact, score: weight });
    }
  }

  list(limit = MAX_CONTACTS): EmailContact[] {
    return [...this.people.values()]
      .sort((a, b) => b.score - a.score || a.email.localeCompare(b.email))
      .slice(0, limit)
      .map(({ email, name }) => ({ email, name }));
  }
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) {
  const results: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await fn(items[index]);
      }
    })
  );
  return results;
}

type Header = { name: string; value: string };
type Listed = { messages?: Array<{ id: string }> };

/** The address headers of the messages a Gmail search finds (newest first). */
async function searchHeaders(accessToken: string, q: string, maxResults: number) {
  const list = await gmailRequest<Listed>(accessToken, "GET", "/messages", { params: { q, maxResults: String(maxResults) } });
  return mapLimit(list.messages ?? [], CONCURRENCY, async (item) => {
    try {
      const message = await gmailRequest<{ labelIds?: string[]; payload?: { headers?: Header[] } }>(accessToken, "GET", `/messages/${item.id}`, {
        params: { format: "metadata", metadataHeaders: ["From", "To", "Cc"] },
      });
      const get = (name: string) => message.payload?.headers?.find((header) => header.name.toLowerCase() === name.toLowerCase())?.value ?? "";
      return { sent: Boolean(message.labelIds?.includes("SENT")), from: get("From"), to: get("To"), cc: get("Cc") };
    } catch {
      return null;
    }
  });
}

/** A typed name or address made safe for one Gmail search term, or null. */
export function contactQuery(value: unknown) {
  if (typeof value !== "string") return null;
  const clean = value.trim().toLowerCase();
  return /^[a-z0-9._%+-]{2,60}(@[a-z0-9.-]{0,60})?$/.test(clean) ? clean : null;
}

/**
 * The user's contacts, most emailed first. With `query`, Gmail is searched for that name or
 * address instead (any time, not just recent mail) and only matches come back.
 */
export async function emailContacts(userId: string, query?: string | null): Promise<{ contacts: EmailContact[]; gmail: boolean }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { clerkUserId: true, gmailConnection: { select: { status: true, account: true } } } });
  const own = new Set([user?.gmailConnection?.account?.toLowerCase()].filter((item): item is string => Boolean(item)));
  const tally = new Tally(own);

  if (!query) {
    const [followUps, sent, suggestions] = await Promise.all([
      prisma.followUp.findMany({ where: { userId, deletedAt: null, contactEmail: { not: null } }, orderBy: { updatedAt: "desc" }, take: 200, select: { contactEmail: true, contactName: true } }),
      prisma.outgoingEmail.findMany({ where: { userId, status: { not: "canceled" } }, orderBy: { createdAt: "desc" }, take: 200, select: { to: true, contactName: true } }),
      prisma.followUpSuggestion.findMany({ where: { userId, status: { notIn: ["muted", "skipped"] } }, orderBy: { sentAt: "desc" }, take: 100, select: { contactEmail: true, contactName: true } }),
    ]);
    for (const item of followUps) {
      const email = searchableEmail(item.contactEmail);
      if (email) tally.add({ email, name: item.contactName || null }, 3);
    }
    for (const item of sent) {
      const email = searchableEmail(item.to);
      if (email) tally.add({ email, name: item.contactName || null }, 3);
    }
    for (const item of suggestions) {
      const email = searchableEmail(item.contactEmail);
      if (email) tally.add({ email, name: item.contactName || null }, 1);
    }
  }

  let gmail = false;
  const clerkUserId = user?.clerkUserId;
  const status = user?.gmailConnection?.status;
  if (clerkUserId && status && status !== "paused" && (await gmailAccess(clerkUserId, userId)) === "allowed") {
    const auth = await googleAccessToken(clerkUserId, GMAIL_READONLY_SCOPE);
    if (auth.status === "ok") {
      if (auth.account) own.add(auth.account.toLowerCase());
      try {
        const searches = query
          ? [searchHeaders(auth.token, `{from:${query} to:${query} cc:${query}} -in:chats`, SEARCH_SAMPLE)]
          : [
              searchHeaders(auth.token, "in:sent newer_than:1y -in:chats", SENT_SAMPLE),
              searchHeaders(auth.token, "-in:sent -in:chats -category:promotions -category:social -category:updates -category:forums newer_than:6m", RECEIVED_SAMPLE),
            ];
        for (const messages of await Promise.all(searches)) {
          for (const message of messages) {
            if (!message) continue;
            // People the user writes to count most; people who write to them count too.
            if (message.sent) for (const contact of parseAddressList(`${message.to},${message.cc}`)) tally.add(contact, 2);
            else for (const contact of parseAddressList(message.from)) tally.add(contact, 1);
            if (query) for (const contact of parseAddressList(`${message.from},${message.to},${message.cc}`)) tally.add(contact, 0.5);
          }
        }
        gmail = true;
      } catch {
        // Gmail is optional here: Mate-E's own contacts still come back.
      }
    }
  }

  let contacts = tally.list();
  if (query) contacts = contacts.filter((contact) => matchesContact(contact, query));
  return { contacts, gmail };
}
