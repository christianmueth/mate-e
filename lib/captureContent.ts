/**
 * Capture text is stored in Card.answer as markdown (AI briefings) or, once edited in the
 * rich editor, as HTML marked with HTML_MARKER. Safe to import on client and server.
 */
export const HTML_MARKER = "<!--mate-e:html-->";

export function isHtmlNotes(notes: string) {
  return notes.startsWith(HTML_MARKER);
}

export function htmlBody(notes: string) {
  return isHtmlNotes(notes) ? notes.slice(HTML_MARKER.length) : notes;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };

/** Plain text for previews, copy and the model. Keeps line breaks between blocks. */
export function notesToPlainText(notes: string) {
  if (!isHtmlNotes(notes)) return notes;
  return htmlBody(notes)
    .replace(/<\/p>\s*<\/li>/gi, "</li>")
    .replace(/<li[^>]*>\s*<p[^>]*>/gi, "<li>")
    .replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, "\n[image: $1]\n")
    // A new paragraph is a blank line, so an email keeps its spacing.
    .replace(/<\/(p|h[1-6]|blockquote|pre)\s*>/gi, "\n\n")
    .replace(/<(br|\/li|\/ul|\/ol)\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name] ?? "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
