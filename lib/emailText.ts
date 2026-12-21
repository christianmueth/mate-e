import { HTML_MARKER, notesToPlainText } from "@/lib/captureContent";

/** Markdown marks that don't belong in a plain-text email. */
function plain(line: string) {
  return line
    .replace(/^#{1,6}\s+/, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, "$1$2")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1 ($2)");
}

const SUBJECT_LINE = /^[\s>#*_-]*\**\s*subject\s*:?\**\s*:?\s*(.+?)\s*\**\s*$/i;
const TO_LINE = /^[\s>*_-]*\**\s*to\s*:\**\s*(?:(.+?)\s*[<(]\s*([^>)\s]+@[^>)\s]+?)\s*[>)]|([^\s<>()]+@[^\s<>()]+))\s*\**\s*$/i;

/** "[Name]", "[Recipient's name]", "[First name]"…: where the recipient's name goes. */
const NAME_PLACEHOLDER = /\[(?:(?:their|recipient(?:'s)?|contact(?:'s)?|client(?:'s)?|first|full)\s*)?name\]|\[recipient\]/gi;
const GREETING = /^(hi|hello|hey|dear|good morning|good afternoon|good evening)\b[^,\n]*,\s*$/i;

/** The email still has a spot for the recipient's name ("Hi [Name],"). */
export function hasNamePlaceholder(body: string) {
  return new RegExp(NAME_PLACEHOLDER.source, "i").test(body);
}

/**
 * The email addressed to `name`: "[Name]"-style placeholders get their first name, or, with none,
 * the greeting line ("Hi,", "Hi Dana,") is rewritten for them. Otherwise unchanged.
 */
export function fillRecipientName(body: string, name: string | null | undefined) {
  const first = (name ?? "").replace(/\s+/g, " ").trim().split(" ")[0] ?? "";
  if (!first || /@/.test(first)) return body;
  if (hasNamePlaceholder(body)) return body.replace(NAME_PLACEHOLDER, first);
  const lines = body.split("\n");
  const index = lines.findIndex((line) => line.trim());
  if (index < 0) return body;
  const greeting = lines[index].trim().match(GREETING);
  if (!greeting) return body;
  const word = greeting[1][0].toUpperCase() + greeting[1].slice(1).toLowerCase();
  lines[index] = `${word} ${first},`;
  return lines.join("\n");
}

/**
 * An email written by "Draft this" (a capture): its subject and plain-text body, or null when
 * the capture isn't an email (no "Subject:" line). Safe on client and server.
 */
export function emailFromNotes(notes: string): { subject: string; body: string; to: string | null; toName: string | null } | null {
  const lines = notesToPlainText(notes).replace(/\r\n/g, "\n").split("\n");
  const index = lines.findIndex((line) => SUBJECT_LINE.test(line));
  if (index < 0 || index > 7) return null;
  // "To: Dana Lee (dana@example.com)", written when the user picked who it's for.
  const toMatch = lines.slice(0, index + 3).map((line) => line.match(TO_LINE)).find(Boolean) ?? null;
  const to = toMatch ? (toMatch[2] ?? toMatch[3] ?? "").trim() : null;
  const toName = toMatch?.[1]?.replace(/^["“]|["”]$/g, "").trim() || null;
  const subject = plain(lines[index].match(SUBJECT_LINE)![1]).replace(/^["“]|["”]$/g, "").trim().slice(0, 200);
  const bodyLines: string[] = [];
  for (const line of lines.slice(index + 1)) {
    // The cited sources Mate-E appends are for the user, not the recipient.
    if (/^#{1,6}\s*Sources\s*$/i.test(line.trim())) break;
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) continue;
    if (TO_LINE.test(line) && !bodyLines.some((item) => item.trim())) continue;
    bodyLines.push(plain(line));
  }
  const body = bodyLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return subject && body ? { subject, body, to: to || null, toName } : null;
}

/** Any briefing as an email to open: the email it holds, or its title as the subject and its text as the body. */
export function briefingAsEmail(title: string, notes: string): { to: string | null; subject: string; body: string } {
  const email = emailFromNotes(notes);
  if (email) return { to: email.to, subject: email.subject, body: email.body };
  return { to: null, subject: title.trim(), body: notesToPlainText(notes).replace(/\r\n/g, "\n").split("\n").map(plain).join("\n").trim() };
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A drafted email as capture text, in the form emailFromNotes reads back: To, Subject, then the message. */
export function emailAsNotes(email: { to?: string | null; toName?: string | null; subject: string; body: string }) {
  const to = email.to?.trim() ?? "";
  const name = (email.toName ?? "").replace(/[<>()"]/g, "").trim();
  const toLine = to ? `To: ${name && name.toLowerCase() !== to.toLowerCase() ? `${name} (${to})` : to}` : name ? `To: ${name}` : "";
  const head = [toLine, email.subject.trim() ? `Subject: ${email.subject.trim()}` : ""].filter(Boolean).join("\n");
  const blocks = [head, ...email.body.replace(/\r\n/g, "\n").trim().split(/\n{2,}/)].filter(Boolean);
  return `${HTML_MARKER}${blocks.map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br>")}</p>`).join("")}`;
}

/** Longest link that Gmail reliably opens. */
export const MAX_GMAIL_URL = 6000;

/** Gmail's compose window with the email filled in. A plain link: it needs no permission from the user. */
export function gmailComposeUrl(email: { to?: string | null; subject: string; body: string }, account?: string | null) {
  const to = email.to?.trim() ?? "";
  const fields: Array<[string, string]> = [["view", "cm"], ["fs", "1"], ["to", /^[^\s@]+@[^\s@]+$/.test(to) ? to : ""], ["su", email.subject.trim()], ["body", email.body.replace(/\r?\n/g, "\r\n")]];
  // Opens the account Mate-E is connected to when several are signed in.
  if (account) fields.unshift(["authuser", account]);
  return `https://mail.google.com/mail/?${fields.filter(([, value]) => value).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&")}`;
}
