import { marked } from "marked";
import { HTML_MARKER, htmlBody, isHtmlNotes, notesToPlainText } from "@/lib/captureContent";
import { sanitizeCaptureHtml } from "@/lib/sanitizeHtml";
import { renderChartBlocks, type ChartHtmlMode } from "@/lib/charts";

/**
 * Downloads of a capture (browser only): PDF, Word, Markdown, plain text and HTML. Every
 * format starts from the same sanitized HTML, so they match what is on screen.
 */

export type ExportFormat = "pdf" | "doc" | "md" | "txt" | "html";

export const EXPORT_FORMATS: Array<{ format: ExportFormat; label: string; detail: string }> = [
  { format: "pdf", label: "PDF", detail: ".pdf" },
  { format: "doc", label: "Word", detail: ".doc" },
  { format: "md", label: "Markdown", detail: ".md" },
  { format: "txt", label: "Plain text", detail: ".txt" },
  { format: "html", label: "Web page", detail: ".html" },
];

/** Same CSS as .capture-doc in globals.css, inlined for standalone files. */
const DOC_CSS = `
body { font-family: Arial, Helvetica, sans-serif; color: #1e293b; font-size: 15px; line-height: 1.6; }
h1 { font-size: 26px; color: #020617; } h2 { font-size: 20px; color: #020617; } h3 { font-size: 17px; color: #0f172a; }
blockquote { border-left: 3px solid #cbd5e1; margin-left: 0; padding-left: 1em; color: #475569; }
a { color: #155e75; } code { background: #f1f5f9; padding: 0 3px; } pre { background: #f1f5f9; padding: 8px 12px; }
img { max-width: 100%; height: auto; } hr { border: 0; border-top: 1px solid #e2e8f0; }
p, ul, ol, blockquote, pre, img { margin: 0 0 0.75em; }
h1, h2, h3 { margin: 1em 0 0.5em; font-weight: 700; line-height: 1.3; }
ul { list-style: disc; padding-left: 1.5em; } ol { list-style: decimal; padding-left: 1.5em; }
li { margin: 0.2em 0; } li > p { margin: 0; }
figure.mate-chart { margin: 0 0 1em; } figure.mate-chart svg, figure.mate-chart img { max-width: 100%; height: auto; border: 0; }
table { border-collapse: collapse; margin: 0 0 0.75em; } th, td { border: 1px solid #e2e8f0; padding: 4px 10px; text-align: left; }
details summary { color: #64748b; font-size: 13px; cursor: pointer; }
`;

/** Charts are drawn into the HTML: inline in a web page, as a picture in a PDF, as a table in Word and text. */
function captureHtml(notes: string, charts: ChartHtmlMode) {
  const html = isHtmlNotes(notes) ? htmlBody(notes) : (marked.parse(notes, { async: false }) as string);
  return renderChartBlocks(sanitizeCaptureHtml(html), charts);
}

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function exportFileName(title: string, format: ExportFormat) {
  const base = title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "capture";
  return `${base}.${format}`;
}

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function standaloneHtml(title: string, body: string, extraHead = "") {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>${extraHead}<style>${DOC_CSS}</style></head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`;
}

export async function exportCapture(input: { title: string; notes: string }, format: ExportFormat) {
  const { title } = input;
  const body = captureHtml(input.notes, format === "html" ? "page" : format === "pdf" ? "image" : "table");
  const fileName = exportFileName(title, format);

  if (format === "html") {
    download(new Blob([standaloneHtml(title, body)], { type: "text/html;charset=utf-8" }), fileName);
    return;
  }
  if (format === "doc") {
    // Word opens HTML saved as .doc, keeping headings, lists, fonts, colors and images.
    const wordHead = '<meta name="ProgId" content="Word.Document"><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]-->';
    const html = standaloneHtml(title, body, wordHead).replace("<html>", '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">');
    download(new Blob(["﻿", html], { type: "application/msword" }), fileName);
    return;
  }
  if (format === "txt") {
    const text = `${title}\n${"=".repeat(Math.min(title.length, 80))}\n\n${notesToPlainText(`${HTML_MARKER}${body}`)}\n`;
    download(new Blob([text], { type: "text/plain;charset=utf-8" }), fileName);
    return;
  }
  if (format === "md") {
    const { default: TurndownService } = await import("turndown");
    const markdown = isHtmlNotes(input.notes)
      ? new TurndownService({ headingStyle: "atx", bulletListMarker: "-", codeBlockStyle: "fenced" }).turndown(body)
          // Tidy list spacing: "-   item" with blank lines between items becomes "- item".
          .replace(/^(\s*)([-*]|\d+\.)\s{2,}/gm, "$1$2 ")
          .replace(/\n[ \t]+\n/g, "\n\n")
          .replace(/(^\s*(?:[-*]|\d+\.) .*)\n\n(?=\s*(?:[-*]|\d+\.) )/gm, "$1\n")
      : input.notes;
    download(new Blob([`# ${title}\n\n${markdown.trim()}\n`], { type: "text/markdown;charset=utf-8" }), fileName);
    return;
  }
  await exportPdf(title, body, fileName);
}

/**
 * PDF: lay the capture out off screen at page width, render it to a canvas and cut it into
 * A4 pages, moving each cut up to the nearest blank row so lines of text aren't split.
 */
async function exportPdf(title: string, body: string, fileName: string) {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import("jspdf"), import("html2canvas-pro")]);
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;width:794px;padding:8px 56px;background:#ffffff;box-sizing:border-box;";
  // Scope the document CSS to the host so the app's own reset styles don't change the layout.
  const scoped = DOC_CSS.replace(/(^|\}|\n)\s*([^{}]+)\{/g, (_, lead: string, selectors: string) =>
    `${lead}\n${selectors.split(",").map((sel) => (sel.trim() === "body" ? ".pdf-root" : `.pdf-root ${sel.trim()}`)).join(", ")} {`);
  host.innerHTML = `<style>${scoped}</style><div class="pdf-root"><h1>${escapeHtml(title)}</h1>${body}</div>`;
  document.body.appendChild(host);
  try {
    await Promise.all(Array.from(host.querySelectorAll("img")).map((img) => (img.complete ? Promise.resolve() : new Promise((resolve) => { img.onload = img.onerror = () => resolve(null); }))));
    const canvas = await html2canvas(host, { scale: 2, useCORS: true, backgroundColor: "#ffffff" });
    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const pxPerPt = canvas.width / pageWidth;
    const marginPt = 40;
    const pagePx = Math.floor((pageHeight - marginPt * 2) * pxPerPt);
    const context = canvas.getContext("2d");
    let top = 0;
    let first = true;
    while (top < canvas.height) {
      let bottom = Math.min(top + pagePx, canvas.height);
      if (bottom < canvas.height && context) bottom = findBlankRow(context, canvas.width, top + Math.floor(pagePx * 0.75), bottom) ?? bottom;
      const slice = document.createElement("canvas");
      slice.width = canvas.width;
      slice.height = bottom - top;
      slice.getContext("2d")!.drawImage(canvas, 0, top, canvas.width, slice.height, 0, 0, canvas.width, slice.height);
      if (!first) pdf.addPage();
      pdf.addImage(slice.toDataURL("image/jpeg", 0.92), "JPEG", 0, marginPt, pageWidth, slice.height / pxPerPt);
      first = false;
      top = bottom;
    }
    pdf.save(fileName);
  } finally {
    host.remove();
  }
}

/** Scan upward from `to` to `from` for a fully white row; returns its y, or null. */
function findBlankRow(context: CanvasRenderingContext2D, width: number, from: number, to: number) {
  const rows = context.getImageData(0, from, width, to - from).data;
  for (let y = to - from - 1; y >= 0; y--) {
    let blank = true;
    for (let x = 0; x < width; x += 4) {
      const i = (y * width + x) * 4;
      if (rows[i] < 245 || rows[i + 1] < 245 || rows[i + 2] < 245) {
        blank = false;
        break;
      }
    }
    if (blank) return from + y;
  }
  return null;
}
