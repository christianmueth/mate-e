import DOMPurify from "dompurify";

/**
 * Client-side cleanup of capture HTML before it is shown or saved: drops scripts, event
 * handlers and unsafe URLs, keeps formatting (inline styles for fonts, colors, alignment).
 */
let hooked = false;

export function sanitizeCaptureHtml(html: string) {
  if (typeof window === "undefined") return "";
  if (!hooked) {
    DOMPurify.addHook("afterSanitizeAttributes", (node) => {
      if (node.tagName === "A") {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      }
    });
    hooked = true;
  }
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, ADD_ATTR: ["target"], FORBID_TAGS: ["style", "form", "input", "button", "iframe"] });
}
