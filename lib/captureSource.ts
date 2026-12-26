/** Reads the text out of what someone gives the Capture tab: notes, a document, slides, a data file, captions or a link. */

import { dataFileText, isDataFileName } from "@/lib/dataFile";

const MAX_SOURCE_CHARS = 30_000;

export function cleanText(s: string) { return s.replace(/\s+/g, " ").trim(); }
export function truncate(s: string, max = MAX_SOURCE_CHARS) { return s.length > max ? s.slice(0, max) : s; }
/** Typed or pasted text, keeping line breaks and tabs so pasted tables keep their rows and columns. */
export function cleanTypedText(s: string) {
  return s.replace(/\r\n?/g, "\n").replace(/[^\S\n\t]+/g, " ").replace(/ *\t */g, "\t").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The spoken words of an .srt or .vtt file, without cue numbers and timings. */
function captionText(raw: string) {
  return cleanText(raw.split(/\r?\n/).filter((row) => !/^(WEBVTT.*|\d+|.*-->.*)$/.test(row.trim())).join(" ").replace(/<[^>]+>/g, ""));
}

export async function extractPdfTextFromBuffer(buf: Buffer): Promise<string> {
  try {
    const pdfParse = (await import('pdf-parse/lib/pdf-parse.js')).default;
    console.log("[StudyNotes/PDF] Starting extraction, buffer size:", buf.length);
    const data = await pdfParse(buf, { max: 0 });
    
    if (!data?.text) {
      console.error("[StudyNotes/PDF] No text content found");
      return "";
    }
    
    const text = cleanText(data.text);
    console.log("[StudyNotes/PDF] Extracted", text.length, "characters");
    return text;
  } catch (error) {
    console.error("[StudyNotes/PDF] Error extracting text:", error);
    return "";
  }
}

export async function extractPptxTextFromBuffer(buf: Buffer): Promise<string> {
  try {
    console.log("[StudyNotes/PPTX] Starting extraction, buffer size:", buf.length);
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(buf);
    
    const slideFiles = Object.keys(zip.files)
      .filter((p) => p.startsWith("ppt/slides/slide") && p.endsWith(".xml"))
      .sort((a, b) => {
        const numA = parseInt(a.match(/slide(\d+)\.xml/)?.[1] || "0");
        const numB = parseInt(b.match(/slide(\d+)\.xml/)?.[1] || "0");
        return numA - numB;
      });
    
    console.log("[StudyNotes/PPTX] Found", slideFiles.length, "slides");
    if (slideFiles.length === 0) return "";
    
    const chunks: string[] = [];
    for (const p of slideFiles) {
      const xml = await zip.files[p].async("string");
      const slideText = (xml.match(/<a:t>([^<]*)<\/a:t>/g) || [])
        .map(match => match.replace(/<a:t>|<\/a:t>/g, ""))
        .filter(text => text.trim().length > 0)
        .join(" ");
      if (slideText.trim()) {
        chunks.push(`[Slide ${chunks.length + 1}] ${cleanText(slideText)}`);
      }
    }
    
    const fullText = chunks.join("\n\n");
    console.log("[StudyNotes/PPTX] Extracted", fullText.length, "characters");
    return fullText;
  } catch (error) {
    console.error("[StudyNotes/PPTX] Error extracting text:", error);
    return "";
  }
}

/** A Word document's text (read where it's needed, so this module doesn't import contextFiles at load). */
async function wordText(buffer: Buffer) {
  const { docxText } = await import("@/lib/contextFiles");
  return docxText(buffer);
}

/**
 * The text of what was given, and for an attached document its bytes and name too (so a
 * presentation can use the pictures inside it).
 */
export async function extractTextFromSource(fd: FormData): Promise<{ text: string; title: string; source: string; file?: { buffer: Buffer; name: string } }> {
  let text = "";
  let attached: { buffer: Buffer; name: string } | undefined;
  const title = (fd.get("title") as string) || "Workspace Briefing";
  let source = "unknown";

  // Handle different content types
  const urlStr = fd.get("url") as string;
  const textContent = fd.get("source") as string;
  // "upload" is a small document sent directly when the Blob upload failed.
  const file = (fd.get("file") ?? fd.get("upload")) as File | null;
  const subtitle = fd.get("subtitle") as File | null;
  const docUrl = (fd.get("docUrl") as string) || "";
  const docName = (fd.get("docName") as string) || "";

  if (textContent) {
    text = truncate(cleanTypedText(textContent));
    source = "text";
  } else if (file) {
    const fileName = file.name.toLowerCase();
    const buffer = Buffer.from(await file.arrayBuffer());
    
    attached = { buffer, name: file.name };
    if (fileName.endsWith(".pdf")) {
      text = await extractPdfTextFromBuffer(buffer);
      source = "pdf";
    } else if (fileName.endsWith(".docx")) {
      text = await wordText(buffer);
      source = "docx";
    } else if (fileName.endsWith(".pptx")) {
      text = await extractPptxTextFromBuffer(buffer);
      source = "pptx";
    } else if (isDataFileName(fileName)) {
      text = await dataFileText(buffer, file.name);
      source = "data";
    }
    text = truncate(text);
  } else if (subtitle && typeof subtitle !== "string") {
    text = truncate(captionText(await subtitle.text()));
    source = "subtitle";
  } else if (docUrl) {
    // Fetch PDF/PPTX/data file from remote URL (e.g. Vercel Blob) to avoid request-size limits.
    try {
      const head = await fetch(docUrl, { method: "HEAD" }).catch(() => null);
      const ct = head?.ok ? head.headers.get("content-type") || "" : "";
      const res = await fetch(docUrl);
      if (!res.ok) throw new Error(`Failed to fetch document (${res.status})`);
      const buffer = Buffer.from(await res.arrayBuffer());

      const lowerName = (docName || "").toLowerCase();
      const isPdf = lowerName.endsWith(".pdf") || ct.includes("application/pdf");
      const isPptx = lowerName.endsWith(".pptx") || ct.includes("presentation");
      const isDocx = lowerName.endsWith(".docx") || ct.includes("wordprocessingml");
      attached = { buffer, name: docName || (isPdf ? "document.pdf" : isPptx ? "slides.pptx" : isDocx ? "document.docx" : "file") };

      if (isDataFileName(lowerName)) {
        text = await dataFileText(buffer, docName);
        source = "data";
      } else if (isPdf) {
        text = await extractPdfTextFromBuffer(buffer);
        source = "pdf";
      } else if (isPptx) {
        text = await extractPptxTextFromBuffer(buffer);
        source = "pptx";
      } else if (isDocx) {
        text = await wordText(buffer);
        source = "docx";
      }

      text = truncate(text);
    } catch (err) {
      console.error("[StudyNotes] docUrl fetch/extract error:", err);
      text = "";
    }
  } else if (urlStr) {
    // For URLs, try to extract content (simplified - you could enhance this)
    try {
      const response = await fetch(urlStr);
      const html = await response.text();
      // Basic text extraction from HTML
      const textOnly = html
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      text = truncate(textOnly);
      source = "url";
    } catch (err) {
      console.error("[StudyNotes] URL fetch error:", err);
      text = `Content from URL: ${urlStr}`;
    }
  }

  if (!text) {
    throw new Error("No content provided");
  }

  return { text, title, source, ...(attached ? { file: attached } : {}) };
}
