import { prisma } from "@/lib/db";
import { cleanTypedText, extractPdfTextFromBuffer, extractPptxTextFromBuffer } from "@/lib/captureSource";
import { dataFileText, isDataFileName, MAX_DATA_FILE_BYTES } from "@/lib/dataFile";

/**
 * Files the user gives the assistant: a spreadsheet to analyse, a PDF or Word document to summarise,
 * slides, notes. The browser uploads the file to Vercel Blob; the server reads its text once, keeps
 * the text (so later chats, the goal's running summary, Autopilot and background jobs can use it)
 * and deletes the uploaded file. Server only.
 */

export const CONTEXT_FILE_PATTERN = /\.(pdf|docx|pptx|xlsx|csv|tsv|tab|json|txt|md)$/i;
export const MAX_FILES_PER_MESSAGE = 3;
/** Text kept per file: a long report or a big table is cut here (data files keep their exact totals). */
const MAX_STORED_CHARS = 60_000;
/** Text sent with the message that attached the files, all files together. */
const MAX_MESSAGE_CHARS = 24_000;

export class ContextFileError extends Error {}

export type SavedFile = { id: string; name: string; kind: string; chars: number; goalId: string | null };

function kindOf(name: string) {
  const lower = name.toLowerCase();
  if (isDataFileName(lower)) return "data";
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".docx")) return "docx";
  if (lower.endsWith(".pptx")) return "pptx";
  return "text";
}

/** Only files the app's own Blob store holds: the server never fetches an address the browser made up. */
export function isBlobUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith(".public.blob.vercel-storage.com") && url.pathname.startsWith("/uploads/");
  } catch {
    return false;
  }
}

function xmlText(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Math.min(Number(code), 0x10ffff)))
    .replace(/&amp;/g, "&");
}

/** A Word document's text, one paragraph per line; table cells are separated by tabs. */
export async function docxText(buffer: Buffer) {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file("word/document.xml");
  if (!file) return "";
  const size = (file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
  if (size > 40_000_000) throw new ContextFileError("That document is too large to read.");
  const xml = await file.async("string");
  const text = xml
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br[^>]*\/>/g, "\n")
    // A table row stays on one line, its cells separated by tabs.
    .replace(/<\/w:p>\s*<\/w:tc>/g, "</w:tc>")
    .replace(/<\/w:tc>\s*<\/w:tr>/g, "</w:tr>")
    .replace(/<\/w:tc>/g, "\t")
    .replace(/<\/w:tr>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g, (_, inner: string) => `\u0000${inner}\u0001`)
    .replace(/<[^>]+>/g, "")
    .replace(/[\u0000\u0001]/g, "");
  return cleanTypedText(xmlText(text));
}

/** The readable text of a file, or "" when there is none (a scanned PDF, an empty sheet). */
export async function fileText(buffer: Buffer, name: string) {
  if (buffer.length > MAX_DATA_FILE_BYTES) throw new ContextFileError("Files can be up to 15MB.");
  const kind = kindOf(name);
  if (kind === "data") return dataFileText(buffer, name, MAX_STORED_CHARS);
  if (kind === "pdf") return extractPdfTextFromBuffer(buffer);
  if (kind === "pptx") return extractPptxTextFromBuffer(buffer);
  if (kind === "docx") return docxText(buffer);
  return cleanTypedText(buffer.toString("utf8").replace(/^\uFEFF/, ""));
}

/**
 * Read the uploaded files, keep their text for the project (and the goal, when the chat is about
 * one), and delete the uploads. Throws ContextFileError with a message for the user.
 */
export async function saveContextFiles(userId: string, projectId: string, goalId: string | null, uploads: Array<{ url: string; name: string }>) {
  if (uploads.length > MAX_FILES_PER_MESSAGE) throw new ContextFileError(`Attach up to ${MAX_FILES_PER_MESSAGE} files at a time.`);
  const saved: SavedFile[] = [];
  const unreadable: string[] = [];
  for (const upload of uploads) {
    const name = upload.name.replace(/^.*[\\/]/, "").slice(0, 160) || "file";
    if (!CONTEXT_FILE_PATTERN.test(name)) throw new ContextFileError(`${name}: Mate-E reads PDF, Word, PowerPoint, Excel, CSV, JSON and text files.`);
    if (!isBlobUrl(upload.url)) throw new ContextFileError(`${name} didn't upload. Try attaching it again.`);
    let text = "";
    try {
      const response = await fetch(upload.url, { cache: "no-store" });
      if (!response.ok) throw new ContextFileError(`${name} didn't upload. Try attaching it again.`);
      const length = Number(response.headers.get("content-length") || 0);
      if (length > MAX_DATA_FILE_BYTES) throw new ContextFileError("Files can be up to 15MB.");
      const buffer = Buffer.from(await response.arrayBuffer());
      // A slideshow is kept slide by slide (with its notes), and the pictures in a slideshow,
      // Word file or PDF are copied first, so a presentation can use them after the file is gone.
      const pictures = /\.(pptx|docx|pdf)$/i.test(name) && buffer.length <= MAX_DATA_FILE_BYTES
        ? await import("@/lib/slideImages").then((module) => module.picturesForText(buffer, name)).catch(() => null)
        : null;
      const body = pictures?.text || (await fileText(buffer, name));
      text = body.trim() || pictures?.block ? `${body.slice(0, MAX_STORED_CHARS - (pictures?.block.length ?? 0))}${pictures?.block ?? ""}` : "";
    } finally {
      // The text is all Mate-E keeps: the uploaded file goes right away.
      await deleteUpload(upload.url);
    }
    if (!text.trim()) {
      unreadable.push(name);
      continue;
    }
    const row = await prisma.contextFile.create({
      data: { userId, projectId, goalId, name, kind: kindOf(name), text, chars: text.length },
      select: { id: true, name: true, kind: true, chars: true, goalId: true },
    });
    saved.push(row);
  }
  return { saved, unreadable };
}

async function deleteUpload(url: string) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  try {
    const { del } = await import("@vercel/blob");
    const { blobToken } = await import("@/lib/blobToken");
    await del(url, { token: blobToken() });
  } catch (error) {
    console.warn("[ContextFiles] couldn't delete an upload:", error instanceof Error ? error.message : error);
  }
}

/** The files' text to send with the message that attached them, shared out within one budget. */
export async function attachedText(userId: string, ids: string[]) {
  if (!ids.length) return "";
  const files = await prisma.contextFile.findMany({ where: { userId, id: { in: ids }, deletedAt: null }, select: { id: true, name: true, text: true } });
  const share = Math.floor(MAX_MESSAGE_CHARS / Math.max(1, files.length));
  return files
    .map((file) => `--- File [${file.id}] ${file.name}${file.text.length > share ? ` (the first ${share.toLocaleString("en-US")} of ${file.text.length.toLocaleString("en-US")} characters; read_file has the rest)` : ""} ---\n${file.text.slice(0, share)}`)
    .join("\n\n");
}

/** One file's text for the read_file tool, from a given position. */
export async function readContextFile(userId: string, projectId: string, id: string, from = 0, size = 15_000) {
  const file = await prisma.contextFile.findFirst({ where: { id, userId, projectId, deletedAt: null }, select: { id: true, name: true, text: true, createdAt: true } });
  if (!file) return null;
  const start = Math.max(0, Math.min(from, file.text.length));
  const end = Math.min(file.text.length, start + size);
  return { id: file.id, name: file.name, added: file.createdAt.toISOString().slice(0, 10), from: start, to: end, of: file.text.length, more: end < file.text.length, text: file.text.slice(start, end) };
}

/** The files a goal (and its project) has, newest first, for context packs. */
export async function filesFor(userId: string, projectId: string, goalId?: string | null, take = 8) {
  return prisma.contextFile.findMany({
    where: { userId, projectId, deletedAt: null, ...(goalId ? { OR: [{ goalId }, { goalId: null }] } : {}) },
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, name: true, kind: true, goalId: true, text: true, createdAt: true },
  });
}
