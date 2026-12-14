import { notesToPlainText } from "@/lib/captureContent";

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

/**
 * An email written by "Draft this" (a capture): its subject and plain-text body, or null when
 * the capture isn't an email (no "Subject:" line). Safe on client and server.
 */
export function emailFromNotes(notes: string): { subject: string; body: string } | null {
  const lines = notesToPlainText(notes).replace(/\r\n/g, "\n").split("\n");
  const index = lines.findIndex((line) => SUBJECT_LINE.test(line));
  if (index < 0 || index > 6) return null;
  const subject = plain(lines[index].match(SUBJECT_LINE)![1]).replace(/^["“]|["”]$/g, "").trim().slice(0, 200);
  const bodyLines: string[] = [];
  for (const line of lines.slice(index + 1)) {
    // The cited sources Mate-E appends are for the user, not the recipient.
    if (/^#{1,6}\s*Sources\s*$/i.test(line.trim())) break;
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) continue;
    bodyLines.push(plain(line));
  }
  const body = bodyLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return subject && body ? { subject, body } : null;
}
