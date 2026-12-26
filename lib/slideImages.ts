import { createHash } from "node:crypto";
import type { SlideImage } from "@/lib/presentationContent";

/**
 * Pictures for presentations, beyond the ones the user attaches (server only):
 *   - pictures inside an attached PowerPoint, Word or PDF file;
 *   - freely licensed photos from Wikimedia Commons, with their credit;
 *   - illustrations generated with OpenAI's image model.
 * Every picture is copied into the app's own Blob store (uploads/images/), because slides only
 * show, and PowerPoint files only embed, pictures from there.
 */

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** Smaller pictures are logos, icons and bullets, not something to put on a slide. */
const MIN_IMAGE_BYTES = 12_000;
const MIN_SIDE = 320;

type Found = { bytes: Buffer; type: "image/jpeg" | "image/png" | "image/webp"; width: number; height: number };

/** Width and height from a JPEG, PNG or WebP header, or null for anything else. */
export function imageInfo(bytes: Buffer): Omit<Found, "bytes"> | null {
  if (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47) {
    return { type: "image/png", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length > 30 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    const chunk = bytes.toString("ascii", 12, 16);
    if (chunk === "VP8X") return { type: "image/webp", width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
    if (chunk === "VP8 ") return { type: "image/webp", width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    if (chunk === "VP8L") {
      const bits = bytes.readUInt32LE(21);
      return { type: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    return null;
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let at = 2; at + 9 < bytes.length;) {
      if (bytes[at] !== 0xff) { at++; continue; }
      const marker = bytes[at + 1];
      // Start-of-frame markers (not DHT 0xC4, JPG 0xC8, DAC 0xCC) carry the size.
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { type: "image/jpeg", height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
      at += 2 + bytes.readUInt16BE(at + 2);
    }
  }
  return null;
}

/** A picture worth putting on a slide: big enough, not a sliver, not too heavy. */
function usable(bytes: Buffer): Found | null {
  if (bytes.length < MIN_IMAGE_BYTES || bytes.length > MAX_IMAGE_BYTES) return null;
  const info = imageInfo(bytes);
  if (!info || info.width < MIN_SIDE || info.height < MIN_SIDE * 0.6) return null;
  const ratio = info.width / info.height;
  return ratio > 0.25 && ratio < 4 ? { bytes, ...info } : null;
}

/** JPEG photos inside a PDF: its DCT-encoded image streams are plain JPEG files. */
function pdfJpegs(pdf: Buffer, limit: number) {
  const found: Buffer[] = [];
  const text = pdf.toString("latin1");
  const filter = /\/Filter\s*(?:\[\s*)?\/DCTDecode/g;
  for (let match = filter.exec(text); match && found.length < limit * 3; match = filter.exec(text)) {
    const start = text.indexOf("stream", match.index);
    if (start < 0) break;
    const dataAt = start + (text.slice(start + 6, start + 8).startsWith("\r\n") ? 8 : 7);
    const end = text.indexOf("endstream", dataAt);
    if (end < 0) break;
    // The JPEG ends at its end-of-image marker; drop the line break before "endstream".
    const stream = pdf.subarray(dataAt, end);
    const last = stream.lastIndexOf(Buffer.from([0xff, 0xd9]));
    found.push(last > 0 ? stream.subarray(0, last + 2) : stream);
    filter.lastIndex = end;
  }
  return found;
}

/** The pictures inside a document the user attached, largest first (at most `limit`). */
export async function imagesInFile(buffer: Buffer, name: string, limit = 6): Promise<Found[]> {
  const lower = name.toLowerCase();
  let candidates: Buffer[] = [];
  try {
    if (lower.endsWith(".pptx") || lower.endsWith(".docx")) {
      const JSZip = (await import("jszip")).default;
      const zip = await JSZip.loadAsync(buffer);
      const folder = lower.endsWith(".pptx") ? "ppt/media/" : "word/media/";
      const files = Object.values(zip.files).filter((file) => !file.dir && file.name.startsWith(folder) && /\.(jpe?g|png|webp)$/i.test(file.name));
      candidates = await Promise.all(files.slice(0, 40).map((file) => file.async("nodebuffer")));
    } else if (lower.endsWith(".pdf")) {
      candidates = pdfJpegs(buffer, limit);
    }
  } catch (error) {
    console.warn("[SlideImages] couldn't read pictures from", lower.slice(-5), error instanceof Error ? error.message : error);
    return [];
  }
  const seen = new Set<string>();
  return candidates
    .map(usable)
    .filter((item): item is Found => {
      if (!item) return false;
      const hash = createHash("sha1").update(item.bytes).digest("hex");
      if (seen.has(hash)) return false;
      seen.add(hash);
      return true;
    })
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .slice(0, limit);
}

/** Copy a picture into the Blob store, where slides can show it. Null without a Blob token. */
export async function storeSlideImage(image: Found, alt: string, credit = ""): Promise<SlideImage | null> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  try {
    const { put } = await import("@vercel/blob");
    const ext = image.type === "image/png" ? "png" : image.type === "image/webp" ? "webp" : "jpg";
    const blob = await put(`uploads/images/deck-${Date.now()}.${ext}`, image.bytes, { access: "public", contentType: image.type, addRandomSuffix: true });
    return { url: blob.url, width: image.width, height: image.height, alt: alt.slice(0, 120), credit: credit.slice(0, 200) };
  } catch (error) {
    console.warn("[SlideImages] couldn't store a picture:", error instanceof Error ? error.message : error);
    return null;
  }
}

const plain = (html: unknown) => (typeof html === "string" ? html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/\s+/g, " ").trim() : "");

type CommonsPage = { title?: string; imageinfo?: Array<{ thumburl?: string; mime?: string; width?: number; height?: number; extmetadata?: Record<string, { value?: unknown }> }> };

/**
 * A freely licensed photo of something real (a place, a product, a building, a kind of object)
 * from Wikimedia Commons, stored with its credit. Null when nothing suitable turns up.
 */
export async function findPhoto(query: string, timeoutMs = 15_000): Promise<SlideImage | null> {
  const search = query.replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  if (!search) return null;
  const headers = { "User-Agent": "Mate-E/1.0 (https://mate-e.com)" };
  try {
    const api = new URL("https://commons.wikimedia.org/w/api.php");
    for (const [key, value] of Object.entries({ action: "query", format: "json", generator: "search", gsrsearch: `filetype:bitmap ${search}`, gsrnamespace: "6", gsrlimit: "8", prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: "1600" })) {
      api.searchParams.set(key, value);
    }
    type Answer = { query?: { pages?: Record<string, CommonsPage & { index?: number }> }; error?: { code?: string } };
    const ask = async () => {
      const response = await fetch(api, { headers, signal: AbortSignal.timeout(timeoutMs) });
      return response.ok ? ((await response.json()) as Answer) : null;
    };
    let data = await ask();
    // Commons' search is sometimes briefly "too busy": try once more.
    if (data?.error) {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      data = await ask();
    }
    if (!data || data.error) return null;
    const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      const meta = info?.extmetadata ?? {};
      const license = plain(meta.LicenseShortName?.value);
      // Only photos anyone may reuse with credit, at a size that looks good on a slide.
      if (!info?.thumburl || !/^image\/(jpeg|png)$/.test(info.mime ?? "") || (info.width ?? 0) < 900) continue;
      // CC0, public domain or plain CC BY (credit only); not share-alike, non-commercial or no-derivatives.
      if (!/^(CC0|Public domain|PD\b|CC BY(?![-\w]))/i.test(license)) continue;
      const file = await fetch(info.thumburl, { headers, signal: AbortSignal.timeout(timeoutMs) }).catch(() => null);
      if (!file?.ok) continue;
      const found = usable(Buffer.from(await file.arrayBuffer()));
      if (!found) continue;
      const artist = plain(meta.Artist?.value).slice(0, 80);
      const title = plain(meta.ObjectName?.value) || (page.title ?? "").replace(/^File:/, "").replace(/\.[a-z]+$/i, "");
      return storeSlideImage(found, title || search, `Photo: ${artist ? `${artist}, ` : ""}${license}, via Wikimedia Commons`);
    }
  } catch (error) {
    console.warn("[SlideImages] photo search failed:", error instanceof Error ? error.message : error);
  }
  return null;
}

/** Image generation needs OpenAI's own API, like web research; PRESENTATION_IMAGES=off turns it off. */
export function imageGenerationAvailable() {
  if (process.env.PRESENTATION_IMAGES === "off" || !process.env.OPENAI_API_KEY?.trim()) return false;
  const base = (process.env.OPENAI_IMAGE_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  return base === "https://api.openai.com/v1" || Boolean(process.env.OPENAI_IMAGE_BASE_URL);
}

/** The look when the deck has none of its own. */
const ILLUSTRATION_STYLE = "Clean, modern editorial illustration for a presentation slide. Flat shapes, soft light, a calm limited palette, generous empty space.";
const ILLUSTRATION_RULES = "No words, letters, numbers, logos, watermarks or recognizable real people.";

/** An illustration for a slide, generated from a short description. Null when it can't be made. */
/** `style` is the deck's own look for its pictures (e.g. "neon wireframe on black, cyan and magenta glow"). */
export async function generateIllustration(prompt: string, options: { userId?: string | null; projectId?: string | null; timeoutMs?: number; style?: string } = {}): Promise<SlideImage | null> {
  const description = prompt.replace(/\s+/g, " ").trim().slice(0, 600);
  if (!description || !imageGenerationAvailable()) return null;
  const base = (process.env.OPENAI_IMAGE_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = process.env.OPENAI_IMAGE_MODEL || "gpt-image-1";
  try {
    const response = await fetch(`${base}/images/generations`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY!.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, prompt: `${options.style ? `Illustration for a presentation slide. Style: ${options.style.slice(0, 300)}. Strong composition with some empty space.` : ILLUSTRATION_STYLE} ${ILLUSTRATION_RULES}\n\nSubject: ${description}`, size: "1536x1024", quality: "medium", n: 1 }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 60_000),
    });
    const data = (await response.json().catch(() => ({}))) as { data?: Array<{ b64_json?: string }>; usage?: { input_tokens?: number; output_tokens?: number } };
    const { logAiRunInBackground } = await import("@/lib/aiRuns");
    void logAiRunInBackground(
      { feature: "presentation_image", trigger: "chat", userId: options.userId ?? null, projectId: options.projectId ?? null },
      { model, ok: response.ok, inputTokens: data.usage?.input_tokens ?? null, outputTokens: data.usage?.output_tokens ?? null },
    ).catch(() => undefined);
    const b64 = data.data?.[0]?.b64_json;
    if (!response.ok || !b64) {
      console.warn("[SlideImages] illustration failed:", response.status);
      return null;
    }
    const found = usable(Buffer.from(b64, "base64"));
    return found ? storeSlideImage(found, description.slice(0, 120), "Illustration made with AI") : null;
  } catch (error) {
    console.warn("[SlideImages] illustration failed:", error instanceof Error ? error.message : error);
    return null;
  }
}
