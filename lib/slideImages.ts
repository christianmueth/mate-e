import { createHash } from "node:crypto";
import { isOwnBlobImageUrl, type SlideImage } from "@/lib/presentationContent";

/**
 * Pictures for presentations, beyond the ones the user attaches (server only):
 *   - pictures inside an attached PowerPoint, Word or PDF file;
 *   - freely licensed photos from Wikimedia Commons, with their credit;
 *   - illustrations generated with OpenAI's image model.
 * Every picture is copied into the app's own Blob store (uploads/images/), or when that fails into
 * its database (served from /api/slide-pictures), because slides only show, and PowerPoint files
 * only embed, pictures kept by the app.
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

const xmlText = (value: string) => value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** The lines of text in a piece of slide XML, one per paragraph (a table's cells joined by " | "). */
function xmlLines(xml: string) {
  const lines: string[] = [];
  const rows = xml.match(/<a:tr\b[\s\S]*?<\/a:tr>/g) ?? [];
  const withoutTables = xml.replace(/<a:tbl\b[\s\S]*?<\/a:tbl>/g, "");
  for (const paragraph of withoutTables.match(/<a:p\b[\s\S]*?<\/a:p>/g) ?? []) {
    const text = xmlText((paragraph.match(/<a:t>([^<]*)<\/a:t>/g) ?? []).map((run) => run.replace(/<\/?a:t>/g, "")).join("")).replace(/\s+/g, " ").trim();
    if (text) lines.push(text);
  }
  for (const row of rows) {
    const cells = (row.match(/<a:tc\b[\s\S]*?<\/a:tc>/g) ?? []).map((cell) => xmlText((cell.match(/<a:t>([^<]*)<\/a:t>/g) ?? []).map((run) => run.replace(/<\/?a:t>/g, "")).join(" ")).replace(/\s+/g, " ").trim());
    if (cells.some(Boolean)) lines.push(cells.join(" | "));
  }
  return lines;
}

/** Relationship id → target path (resolved against the part's folder) from a .rels file. */
function relations(xml: string, folder: string) {
  const map = new Map<string, { target: string; type: string }>();
  for (const tag of xml.match(/<Relationship\b[^>]*>/g) ?? []) {
    const id = tag.match(/\bId="([^"]+)"/)?.[1];
    const target = tag.match(/\bTarget="([^"]+)"/)?.[1];
    const type = tag.match(/\bType="([^"]+)"/)?.[1] ?? "";
    if (!id || !target || /TargetMode="External"/.test(tag)) continue;
    const parts = [...folder.split("/").filter(Boolean)];
    for (const piece of target.split("/")) {
      if (piece === "..") parts.pop();
      else if (piece && piece !== ".") parts.push(piece);
    }
    map.set(id, { target: target.startsWith("/") ? target.slice(1) : parts.join("/"), type });
  }
  return map;
}

export type SlideshowPicture = Found & { slide: number; slideTitle: string };

/**
 * A PowerPoint the user gave, slide by slide: each slide's title, text, tables and speaker
 * notes, and the pictures on it (in order, not the theme's logos and backgrounds). The text
 * says which slide has pictures, so the new deck can reuse each picture where it belongs.
 */
export async function readSlideshow(buffer: Buffer, maxPictures = 10): Promise<{ text: string; pictures: SlideshowPicture[] } | null> {
  try {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(buffer);
    const read = (path: string) => zip.file(path)?.async("string") ?? Promise.resolve("");
    // The slides in the order they are shown.
    const presentationRels = relations(await read("ppt/_rels/presentation.xml.rels"), "ppt");
    const order = [...(await read("ppt/presentation.xml")).matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/g)].map((match) => presentationRels.get(match[1])?.target).filter((path): path is string => Boolean(path));
    const slidePaths = order.length ? order : Object.keys(zip.files).filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path)).sort((a, b) => Number(a.match(/(\d+)\.xml/)![1]) - Number(b.match(/(\d+)\.xml/)![1]));

    const slides: Array<{ title: string; lines: string[]; notes: string; media: string[] }> = [];
    for (const path of slidePaths.slice(0, 80)) {
      const xml = await read(path);
      if (!xml) continue;
      const name = path.split("/").pop()!;
      const rels = relations(await read(path.replace(name, `_rels/${name}.rels`)), path.slice(0, path.lastIndexOf("/")));
      const shapes = xml.match(/<p:sp\b[\s\S]*?<\/p:sp>/g) ?? [];
      const titleShape = shapes.find((shape) => /<p:ph\b[^>]*type="(title|ctrTitle)"/.test(shape));
      const title = titleShape ? xmlLines(titleShape).join(" ") : "";
      const lines = xmlLines(titleShape ? xml.replace(titleShape, "") : xml).filter((text) => !/^\d{1,3}$/.test(text));
      const media = [...xml.matchAll(/r:embed="([^"]+)"/g)].map((match) => rels.get(match[1])?.target).filter((target): target is string => Boolean(target && /^ppt\/media\//.test(target)));
      const notesPath = [...rels.values()].find((rel) => rel.type.endsWith("/notesSlide"))?.target;
      const notes = notesPath ? xmlLines(await read(notesPath)).filter((text) => !/^\d{1,3}$/.test(text)).join(" ") : "";
      slides.push({ title, lines, notes, media: [...new Set(media)] });
    }
    if (!slides.length) return null;

    // Each picture's contents (some files keep a copy per slide), so the same picture is known anywhere.
    const hashOf = new Map<string, string>();
    const bytesOf = new Map<string, Buffer>();
    for (const path of [...new Set(slides.flatMap((slide) => slide.media))].filter((path) => /\.(jpe?g|png|webp)$/i.test(path)).slice(0, 120)) {
      const bytes = await zip.file(path)?.async("nodebuffer");
      if (!bytes) continue;
      bytesOf.set(path, bytes);
      hashOf.set(path, createHash("sha1").update(bytes).digest("hex"));
    }
    // A picture on many slides is a logo or a decoration, not content.
    const slidesWith = new Map<string, Set<number>>();
    slides.forEach((slide, at) => slide.media.forEach((path) => { const hash = hashOf.get(path); if (hash) slidesWith.set(hash, (slidesWith.get(hash) ?? new Set()).add(at)); }));
    const repeated = (hash: string) => (slidesWith.get(hash)?.size ?? 0) >= Math.max(3, Math.ceil(slides.length / 3));

    const pictures: SlideshowPicture[] = [];
    const seen = new Set<string>();
    const hasPicture = new Set<number>();
    for (const [at, slide] of slides.entries()) {
      for (const path of slide.media) {
        const hash = hashOf.get(path);
        if (pictures.length >= maxPictures || !hash || seen.has(hash) || repeated(hash)) continue;
        seen.add(hash);
        const found = usable(bytesOf.get(path)!);
        if (!found) continue;
        pictures.push({ ...found, slide: at + 1, slideTitle: slide.title });
        hasPicture.add(at + 1);
      }
    }
    const text = slides.map((slide, at) => [
      `Slide ${at + 1}${slide.title ? `: ${slide.title}` : ""}`,
      ...slide.lines.map((text) => `- ${text}`),
      hasPicture.has(at + 1) ? `(This slide has ${pictures.filter((picture) => picture.slide === at + 1).length === 1 ? "a picture" : "pictures"}: see the pictures from slide ${at + 1}.)` : "",
      slide.notes ? `Speaker notes: ${slide.notes}` : "",
    ].filter(Boolean).join("\n")).join("\n\n");
    return { text, pictures };
  } catch (error) {
    console.warn("[SlideImages] couldn't read the slideshow:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Where pictures are stored: the Blob store (tests swap `put` for a stand-in). */
export const pictureStore = {
  put: async (pathname: string, bytes: Buffer, options: { access: "public"; contentType: string; addRandomSuffix: boolean }) => (await import("@vercel/blob")).put(pathname, bytes, { ...options, token: (await import("@/lib/blobToken")).blobToken() }),
};

/** Why the last picture couldn't go into the Blob store ("" when it could), for the deck's note and the picture check. */
let lastStoreProblem = "";
export function storeProblem() {
  return lastStoreProblem;
}

/** The site's own address, for pictures it serves itself. */
export function siteOrigin() {
  if (process.env.VERCEL_ENV === "production") return "https://mate-e.com";
  const explicit = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (explicit) return explicit;
  return process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3005";
}

/** Keep a picture in the database and serve it from the site (when the Blob store can't take it). */
async function storeInDatabase(image: Found): Promise<string | null> {
  try {
    const { prisma } = await import("@/lib/db");
    const saved = await prisma.slidePicture.create({ data: { contentType: image.type, bytes: image.bytes, width: image.width, height: image.height }, select: { id: true } });
    return `${siteOrigin()}/api/slide-pictures/${saved.id}`;
  } catch (error) {
    console.warn("[SlideImages] couldn't keep a picture in the database:", error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Copy a picture where slides can show it: the Blob store, or (when it has no token or refuses)
 * the app's own database, served from /api/slide-pictures. Null only when both fail.
 */
export async function storeSlideImage(image: Found, alt: string, credit = ""): Promise<SlideImage | null> {
  let url: string | null = null;
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    try {
      const ext = image.type === "image/png" ? "png" : image.type === "image/webp" ? "webp" : "jpg";
      const blob = await pictureStore.put(`uploads/images/deck-${Date.now()}.${ext}`, image.bytes, { access: "public", contentType: image.type, addRandomSuffix: true });
      if (isOwnBlobImageUrl(blob.url)) url = blob.url;
      else lastStoreProblem = `the Blob store gave an unexpected address (${new URL(blob.url).hostname})`;
    } catch (error) {
      lastStoreProblem = `the Blob store refused it: ${(error instanceof Error ? error.message : String(error)).slice(0, 160)}`;
      console.warn("[SlideImages] couldn't store a picture:", lastStoreProblem);
    }
  } else {
    lastStoreProblem = "no Blob store is connected (BLOB_READ_WRITE_TOKEN is missing)";
  }
  if (!url) url = await storeInDatabase(image);
  else lastStoreProblem = "";
  return url ? { url, width: image.width, height: image.height, alt: alt.slice(0, 120), credit: credit.slice(0, 200) } : null;
}

const plain = (html: unknown) => (typeof html === "string" ? html.replace(/<[^>]+>/g, " ").replace(/&#x([0-9a-f]{1,6});/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16))).replace(/&#(\d{1,7});/g, (_, code: string) => String.fromCodePoint(Number(code))).replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim() : "");

type CommonsPage = { title?: string; imageinfo?: Array<{ thumburl?: string; mime?: string; width?: number; height?: number; extmetadata?: Record<string, { value?: unknown }> }> };

/**
 * A freely licensed photo of something real (a place, a product, a building, a kind of object)
 * from Wikimedia Commons, stored with its credit. Null when nothing suitable turns up.
 */
/** A photo a search found, before it is downloaded: a small preview to look at, and where to get it. */
export type PhotoCandidate = { preview: string; title: string; download: string; credit: string; source: string; width: number; height: number };

/**
 * Looks at the candidates and picks the one that shows the slide best: its index, -1 when none
 * does, or null when it couldn't decide (then the best-ranked one is used).
 */
export type PhotoChooser = (candidates: PhotoCandidate[], timeoutMs: number) => Promise<number | null>;

/**
 * A freely licensed photo for a slide, from Openverse (millions of openly licensed photos, from
 * Flickr, Wikimedia and museums) and Wikimedia Commons. Credited; null when none suits.
 * `exclude`: the `source` of photos already shown, so "another photo" finds a different one.
 * `choose`: looks at several candidates and picks the one that shows the slide; without it, the
 * best-ranked match is taken.
 */
export async function findPhoto(query: string, timeoutMs = 15_000, options: { exclude?: string[]; choose?: PhotoChooser } = {}): Promise<FoundPhoto | null> {
  const deadline = Date.now() + timeoutMs;
  const skip = new Set(options.exclude ?? []);
  const wanted = options.choose ? 6 : 3;
  const each = Math.max(5_000, Math.floor(timeoutMs / (options.choose ? 3 : 2)));
  // Stock photo libraries first when a key is set (modern, professional photos, free to use), then
  // the open libraries.
  let candidates = await stockCandidates(query, Math.min(each, 8_000), skip);
  if (candidates.length < wanted && openverseBusyUntil < Date.now() && deadline - Date.now() > 4_000) candidates = [...candidates, ...(await openverseCandidates(query, Math.min(each, deadline - Date.now()), skip))];
  if (candidates.length < wanted && deadline - Date.now() > 4_000) candidates = [...candidates, ...(await commonsCandidates(query, Math.max(4_000, Math.min(each, deadline - Date.now())), skip))];
  // A long search often finds nothing: once more with its first two words ("busy cafe laptop" → "busy cafe").
  const shorter = query.trim().split(/\s+/).slice(0, 2).join(" ");
  if (!candidates.length && shorter !== query.trim() && deadline - Date.now() > 4_000) candidates = await commonsCandidates(shorter, deadline - Date.now(), skip);
  candidates = candidates.slice(0, wanted);
  if (!candidates.length) return null;
  let order = candidates;
  let chosen = false;
  if (options.choose && deadline - Date.now() > 5_000) {
    const pick = await options.choose(candidates, Math.max(4_000, deadline - Date.now() - 3_000)).catch(() => null);
    if (pick === -1) return null;
    if (pick !== null && candidates[pick]) {
      order = [candidates[pick]];
      chosen = true;
    }
  }
  for (const candidate of order) {
    if (Date.now() > deadline + 5_000) break;
    const file = await fetch(candidate.download, { headers: { "User-Agent": "Mate-E/1.0 (https://mate-e.com)" }, signal: AbortSignal.timeout(Math.max(4_000, deadline - Date.now() + 5_000)) }).catch(() => null);
    if (!file?.ok || Number(file.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) continue;
    const found = usable(Buffer.from(await file.arrayBuffer()));
    if (!found) continue;
    const stored = await storeSlideImage(found, candidate.title || query, candidate.credit);
    return stored ? { ...stored, source: candidate.source, ...(chosen ? { chosen: true } : {}) } : null;
  }
  return null;
}

/** Which stock photo libraries have a key here (PIXABAY_API_KEY, PEXELS_API_KEY). */
export function stockPhotoSources() {
  return [process.env.PIXABAY_API_KEY?.trim() ? "Pixabay" : "", process.env.PEXELS_API_KEY?.trim() ? "Pexels" : ""].filter(Boolean);
}

/**
 * Candidates from the stock photo libraries that have a key, asked at the same time: Pixabay
 * (pictures may be downloaded and kept, not linked to) and Pexels. Both free to use; credited anyway.
 */
async function stockCandidates(query: string, timeoutMs: number, skip: Set<string>): Promise<PhotoCandidate[]> {
  const search = query.replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  if (!search) return [];
  const pixabayKey = process.env.PIXABAY_API_KEY?.trim();
  const pexelsKey = process.env.PEXELS_API_KEY?.trim();
  const pixabay = async (): Promise<PhotoCandidate[]> => {
    if (!pixabayKey) return [];
    const api = new URL("https://pixabay.com/api/");
    for (const [key, value] of Object.entries({ key: pixabayKey, q: search, image_type: "photo", orientation: "horizontal", safesearch: "true", per_page: "12", min_width: "1200" })) api.searchParams.set(key, value);
    const response = await fetch(api, { signal: AbortSignal.timeout(timeoutMs) }).catch(() => null);
    if (!response?.ok) return [];
    type Hit = { id?: number; tags?: string; webformatURL?: string; largeImageURL?: string; imageWidth?: number; imageHeight?: number; user?: string };
    const data = (await response.json().catch(() => null)) as { hits?: Hit[] } | null;
    return (data?.hits ?? [])
      .filter((hit) => hit.largeImageURL && hit.webformatURL && !skip.has(hit.largeImageURL))
      .slice(0, 6)
      .map((hit) => ({ preview: hit.webformatURL!, title: hit.tags || search, download: hit.largeImageURL!, credit: `Photo: ${hit.user ? `${plain(hit.user).slice(0, 60)}, ` : ""}via Pixabay`, source: hit.largeImageURL!, width: hit.imageWidth ?? 1600, height: hit.imageHeight ?? 900 }));
  };
  const pexels = async (): Promise<PhotoCandidate[]> => {
    if (!pexelsKey) return [];
    const api = new URL("https://api.pexels.com/v1/search");
    for (const [key, value] of Object.entries({ query: search, orientation: "landscape", per_page: "12" })) api.searchParams.set(key, value);
    const response = await fetch(api, { headers: { Authorization: pexelsKey }, signal: AbortSignal.timeout(timeoutMs) }).catch(() => null);
    if (!response?.ok) return [];
    type Photo = { width?: number; height?: number; alt?: string; photographer?: string; src?: { medium?: string; large2x?: string } };
    const data = (await response.json().catch(() => null)) as { photos?: Photo[] } | null;
    return (data?.photos ?? [])
      .filter((photo) => photo.src?.large2x && photo.src.medium && !skip.has(photo.src.large2x))
      .slice(0, 6)
      .map((photo) => ({ preview: photo.src!.medium!, title: photo.alt || search, download: photo.src!.large2x!, credit: `Photo: ${photo.photographer ? `${plain(photo.photographer).slice(0, 60)}, ` : ""}via Pexels`, source: photo.src!.large2x!, width: photo.width ?? 1600, height: photo.height ?? 900 }));
  };
  try {
    const [a, b] = await Promise.all([pixabay(), pexels()]);
    // Alternated, so both libraries are among the first few candidates.
    return Array.from({ length: Math.max(a.length, b.length) }, (_, at) => [a[at], b[at]]).flat().filter((item): item is PhotoCandidate => Boolean(item));
  } catch (error) {
    console.warn("[SlideImages] stock photo search failed:", error instanceof Error ? error.message : error);
    return [];
  }
}

/** Titles and descriptions of things that aren't photos of a subject: maps, diagrams, logos, documents... */
const NOT_A_PHOTO = /\b(maps?|diagrams?|logos?|flags?|coat of arms|emblems?|charts?|graphs?|floor ?plans?|blueprints?|scans?|scanned|documents?|screenshots?|posters?|infographics?|icons?|svg|signatures?|postage stamps?|banknotes?|coins?|clip ?art|engravings?|lithographs?|manuscripts?|newspapers?|book covers?)\b/i;

/**
 * How well a found photo's title, tags and description match the search: the share of its words
 * (4 letters or more) they contain. -1 for something that isn't a photo of a subject.
 */
export function photoScore(query: string, text: string) {
  const about = text.toLowerCase();
  const asked = query.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  if (NOT_A_PHOTO.test(about) && !asked.some((word) => word.length > 2 && NOT_A_PHOTO.test(word))) return -1;
  const words = asked.filter((word) => word.length >= 4);
  if (!words.length) return 1;
  const stem = (word: string) => word.replace(/(ies|es|s)$/, "");
  return words.filter((word) => about.includes(stem(word))).length / words.length;
}

/** Search results best first: the closest matches, wide ones before tall; non-photos left out (the picture check judges the rest). */
function rankPhotos<T>(query: string, items: T[], describe: (item: T) => string, wide: (item: T) => boolean) {
  return items
    .map((item, at) => ({ item, at, score: photoScore(query, describe(item)) }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => b.score - a.score || Number(wide(b.item)) - Number(wide(a.item)) || a.at - b.at)
    .map((entry) => entry.item);
}

/** A found photo, with the address it came from (not kept in the deck); `chosen` when it was picked by looking at it. */
export type FoundPhoto = SlideImage & { source?: string; chosen?: boolean };

/** Openverse limits anonymous searches; after it says "too many", it is skipped for a while. */
let openverseBusyUntil = 0;

type OpenverseResult = { url?: string; thumbnail?: string; title?: string; creator?: string; license?: string; license_version?: string; source?: string; width?: number; height?: number; filetype?: string; tags?: Array<{ name?: string }> };

async function openverseCandidates(query: string, timeoutMs: number, skip: Set<string>): Promise<PhotoCandidate[]> {
  const search = query.replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  if (!search) return [];
  const headers = { "User-Agent": "Mate-E/1.0 (https://mate-e.com)" };
  try {
    const api = new URL("https://api.openverse.org/v1/images/");
    // Credit-only licenses (CC BY), no rights reserved (CC0) and public domain; wide photos.
    for (const [key, value] of Object.entries({ q: search, license: "by,cc0,pdm", page_size: "20", mature: "false" })) api.searchParams.set(key, value);
    const response = await fetch(api, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (response.status === 429 || response.status === 403) openverseBusyUntil = Date.now() + 10 * 60_000;
    if (!response.ok) return [];
    const data = (await response.json()) as { results?: OpenverseResult[] };
    // The closest matches first (title and tags), wide ones before tall: they suit slides best.
    const results = rankPhotos(search, data.results ?? [], (item) => `${item.title ?? ""} ${(item.tags ?? []).map((tag) => tag.name ?? "").join(" ")}`, (item) => (item.width ?? 0) >= (item.height ?? 1) * 1.2);
    return results
      .filter((item) => item.url && !skip.has(item.url) && /^https:\/\//.test(item.url) && (item.width ?? 0) >= 900 && (!item.filetype || /^(jpe?g|png)$/i.test(item.filetype)))
      .slice(0, 6)
      .map((item) => {
        const license = item.license === "pdm" ? "Public domain" : `${(item.license ?? "").toUpperCase().replace(/^BY$/, "CC BY")}${item.license === "cc0" ? "" : ` ${item.license_version ?? ""}`}`.trim();
        const where = item.source ? ` via ${item.source.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}` : " via Openverse";
        return {
          preview: item.thumbnail && /^https:\/\//.test(item.thumbnail) ? item.thumbnail : item.url!,
          title: plain(item.title) || search,
          download: item.url!,
          credit: `Photo: ${item.creator ? `${plain(item.creator).slice(0, 60)}, ` : ""}${license}${where}`,
          source: item.url!,
          width: item.width ?? 1600,
          height: item.height ?? 900,
        };
      });
  } catch (error) {
    console.warn("[SlideImages] Openverse search failed:", error instanceof Error ? error.message : error);
    return [];
  }
}

async function commonsCandidates(query: string, timeoutMs: number, skip: Set<string> = new Set()): Promise<PhotoCandidate[]> {
  const search = query.replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  if (!search) return [];
  const headers = { "User-Agent": "Mate-E/1.0 (https://mate-e.com)" };
  try {
    const api = new URL("https://commons.wikimedia.org/w/api.php");
    for (const [key, value] of Object.entries({ action: "query", format: "json", generator: "search", gsrsearch: `filetype:bitmap ${search}`, gsrnamespace: "6", gsrlimit: "15", prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: "1280" })) {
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
    if (!data || data.error) return [];
    // The closest matches first (title, description and categories), wide ones before tall.
    const ordered = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const pages = rankPhotos(
      search,
      ordered,
      (page) => {
        const meta = page.imageinfo?.[0]?.extmetadata ?? {};
        return `${page.title ?? ""} ${plain(meta.ObjectName?.value)} ${plain(meta.ImageDescription?.value).slice(0, 400)} ${plain(meta.Categories?.value)}`;
      },
      (page) => (page.imageinfo?.[0]?.width ?? 0) >= (page.imageinfo?.[0]?.height ?? 1) * 1.2,
    );
    const found: PhotoCandidate[] = [];
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      const meta = info?.extmetadata ?? {};
      const license = plain(meta.LicenseShortName?.value);
      // Only photos anyone may reuse with credit, at a size that looks good on a slide.
      if (!info?.thumburl || skip.has(info.thumburl) || !/^image\/(jpeg|png)$/.test(info.mime ?? "") || (info.width ?? 0) < 900) continue;
      // CC0, public domain, CC BY or CC BY-SA (shown unchanged, with credit and license); not
      // non-commercial or no-derivatives.
      if (!/^(CC0|Public domain|PD\b|CC BY(-SA)?(?![-\w]))/i.test(license)) continue;
      const artist = plain(meta.Artist?.value).slice(0, 80);
      const title = plain(meta.ObjectName?.value) || (page.title ?? "").replace(/^File:/, "").replace(/\.[a-z]+$/i, "");
      found.push({
        // A standard Wikimedia thumbnail width (they discourage unusual ones).
        preview: info.thumburl.replace(/\/1280px-/, "/500px-"),
        title: title || search,
        download: info.thumburl,
        credit: `Photo: ${artist ? `${artist}, ` : ""}${license}, via Wikimedia Commons`,
        source: info.thumburl,
        width: info.width ?? 1600,
        height: info.height ?? 900,
      });
      if (found.length >= 6) break;
    }
    return found;
  } catch (error) {
    console.warn("[SlideImages] photo search failed:", error instanceof Error ? error.message : error);
    return [];
  }
}
/** Image generation needs OpenAI's own API, like web research; PRESENTATION_IMAGES=off turns it off. */
export function imageGenerationAvailable() {
  if (process.env.PRESENTATION_IMAGES === "off" || !process.env.OPENAI_API_KEY?.trim()) return false;
  const base = (process.env.OPENAI_IMAGE_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  return base === "https://api.openai.com/v1" || Boolean(process.env.OPENAI_IMAGE_BASE_URL);
}

/** Image models to try, newest first; OPENAI_IMAGE_MODEL, when set, goes before them. */
const ILLUSTRATION_MODELS = ["gpt-image-2.6-flare", "gpt-image-2.5-flare", "gpt-image-2"];

/** Why the last illustration couldn't be made ("model status"), "" after one that worked. */
let lastIllustrationProblem = "";
/** Models this server was refused recently (until when), so each picture doesn't ask again. */
const refusedModels = new Map<string, number>();
export function illustrationProblem() {
  return lastIllustrationProblem;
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
  const request = `${options.style ? `Illustration for a presentation slide. Style: ${options.style.slice(0, 300)}. Strong composition with some empty space.` : ILLUSTRATION_STYLE} ${ILLUSTRATION_RULES}\n\nSubject: ${description}`;
  const deadline = Date.now() + (options.timeoutMs ?? 60_000);
  const ask = (model: string) => fetch(`${base}/images/generations`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY!.trim()}`, "Content-Type": "application/json" },
    // GPT Image models always answer with the picture in base64.
    body: JSON.stringify({ model, prompt: request, size: "1536x1024", quality: "medium", n: 1 }),
    signal: AbortSignal.timeout(Math.max(5_000, deadline - Date.now())),
  });
  // OpenAI retires image models often (DALL-E 3 in May 2026, gpt-image-1 in October): when one is
  // refused (gone, or not open to this account), the next is tried.
  const all = [...new Set([process.env.OPENAI_IMAGE_MODEL, ...ILLUSTRATION_MODELS].filter((item): item is string => Boolean(item)))];
  const open = all.filter((item) => (refusedModels.get(item) ?? 0) < Date.now());
  const models = open.length ? open : all;
  let model = models[0];
  try {
    let response = await ask(model);
    for (const next of models.slice(1)) {
      if (![400, 403, 404].includes(response.status) || deadline - Date.now() < 15_000) break;
      const reason = (await response.text().catch(() => "")).slice(0, 200);
      console.warn("[SlideImages] illustration model refused:", model, response.status, reason);
      lastIllustrationProblem = `${model} ${response.status}`;
      refusedModels.set(model, Date.now() + 60 * 60_000);
      model = next;
      response = await ask(model);
    }
    const data = (await response.json().catch(() => ({}))) as { data?: Array<{ b64_json?: string }>; usage?: { input_tokens?: number; output_tokens?: number } };
    const { logAiRunInBackground } = await import("@/lib/aiRuns");
    void logAiRunInBackground(
      { feature: "presentation_image", trigger: "chat", userId: options.userId ?? null, projectId: options.projectId ?? null },
      { model, ok: response.ok, inputTokens: data.usage?.input_tokens ?? null, outputTokens: data.usage?.output_tokens ?? null },
    ).catch(() => undefined);
    const b64 = data.data?.[0]?.b64_json;
    if (!response.ok || !b64) {
      console.warn("[SlideImages] illustration failed:", model, response.status);
      lastIllustrationProblem = `${model} ${response.status}`;
      return null;
    }
    lastIllustrationProblem = "";
    const found = usable(Buffer.from(b64, "base64"));
    return found ? storeSlideImage(found, description.slice(0, 120), "Illustration made with AI") : null;
  } catch (error) {
    console.warn("[SlideImages] illustration failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

// --- Pictures kept with a file's text ------------------------------------------------------------

const PICTURE_LINE = /^- (.{1,160}?): (https:\/\/[a-z0-9.-]+\.public\.blob\.vercel-storage\.com\/uploads\/images\/\S+|https?:\/\/[a-z0-9.:-]+\/api\/slide-pictures\/[a-z0-9]{20,40}) \((\d{2,5})x(\d{2,5})\)$/gm;

/**
 * The pictures inside a file the user attached in the chat, copied to the Blob store and listed
 * at the end of its kept text (the file itself is deleted), so a presentation made from that
 * file later can still use them. "" when it has none.
 */
export async function picturesForText(buffer: Buffer, name: string): Promise<{ text: string | null; block: string }> {
  const lower = name.toLowerCase();
  let text: string | null = null;
  let stored: SlideImage[] = [];
  if (lower.endsWith(".pptx")) {
    const slideshow = await readSlideshow(buffer, 10);
    if (slideshow) {
      text = slideshow.text;
      stored = (await Promise.all(slideshow.pictures.map((picture) => storeSlideImage(picture, `From slide ${picture.slide} of ${name}${picture.slideTitle ? ` ("${picture.slideTitle.slice(0, 60)}")` : ""}`)))).filter((image): image is SlideImage => Boolean(image));
    }
  } else if (lower.endsWith(".docx") || lower.endsWith(".pdf")) {
    const inside = await imagesInFile(buffer, name, 6);
    stored = (await Promise.all(inside.map((image, at) => storeSlideImage(image, `Picture ${at + 1} from ${name}`)))).filter((image): image is SlideImage => Boolean(image));
  }
  const block = stored.length ? `\n\nPictures in this file (kept for presentations):\n${stored.map((image) => `- ${image.alt.replace(/[\r\n:]+/g, " ")}: ${image.url} (${image.width}x${image.height})`).join("\n")}` : "";
  return { text, block };
}

/** Kept file text without its picture list (the pictures travel separately). */
export function withoutPictureList(text: string) {
  return text.replace(/\n*Pictures in this file \(kept for presentations\):\n(?:- .*\n?)*/g, "").trimEnd();
}

/** The pictures listed in kept file text (see picturesForText). */
export function picturesFromText(text: string): SlideImage[] {
  const seen = new Set<string>();
  return [...text.matchAll(PICTURE_LINE)].flatMap((match) => {
    if (seen.has(match[2]) || !isOwnBlobImageUrl(match[2])) return [];
    seen.add(match[2]);
    return [{ url: match[2], width: Number(match[3]), height: Number(match[4]), alt: match[1] }];
  });
}

// --- Websites named in the material ----------------------------------------------------------------

const SITE = /\b(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|org|net|io|ai|co|app|dev|so|xyz|tech|me|info|biz|us|uk|de|eu|fr|nl|es|it|ca|au|ch|at|se|no|dk|fi|ie|nz|in|jp))(\/[^\s)<>"']*)?/gi;

/** The websites a user's material names (at most `limit`), as https addresses. */
export function websitesIn(text: string, limit = 2): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(SITE)) {
    const host = match[1].toLowerCase();
    if (/^(www\.)?(example|localhost)\./.test(host) || host.endsWith(".public.blob.vercel-storage.com")) continue;
    const address = `https://${host}${(match[2] ?? "").replace(/[.,;:!?]+$/, "")}`;
    if (!found.some((item) => new URL(item).host === host)) found.push(address);
    if (found.length >= limit) break;
  }
  return found;
}

/** A public host name, never a private address. */
function publicHost(host: string) {
  return !/^(localhost|.*\.local|.*\.internal)$/i.test(host) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && !host.includes(":") && host.includes(".");
}

/** A public web address, its redirects followed by hand so every hop is public. Null when it can't be read. */
export async function fetchPublic(address: string | URL, accept: string, timeoutMs: number): Promise<{ url: URL; response: Response } | null> {
  const deadline = Date.now() + timeoutMs;
  const headers = { "User-Agent": "Mozilla/5.0 (compatible; Mate-E/1.0; +https://mate-e.com)", Accept: accept };
  try {
    let url = new URL(address);
    for (let hop = 0; hop < 4; hop++) {
      if ((url.protocol !== "https:" && url.protocol !== "http:") || !publicHost(url.hostname)) return null;
      const response = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(Math.max(1_000, deadline - Date.now())) });
      const next = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
      if (!next) return response.ok ? { url, response } : null;
      url = new URL(next, url);
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * The text of a website the user named, and its preview picture (stored with a credit), so slides
 * about it say what it really says. Null when it can't be read.
 */
export async function readWebsite(address: string, timeoutMs = 10_000): Promise<{ url: string; title: string; text: string; image: SlideImage | null } | null> {
  const deadline = Date.now() + timeoutMs;
  const headers = { "User-Agent": "Mozilla/5.0 (compatible; Mate-E/1.0; +https://mate-e.com)", Accept: "text/html" };
  try {
    let url = new URL(address);
    let response: Response | null = null;
    // Follow redirects by hand, so every hop is a public website.
    for (let hop = 0; hop < 4; hop++) {
      if (url.protocol !== "https:" && url.protocol !== "http:") return null;
      if (!publicHost(url.hostname)) return null;
      response = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(Math.max(1_000, deadline - Date.now())) });
      const next = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
      if (!next) break;
      url = new URL(next, url);
    }
    if (!response?.ok || !/text\/html/i.test(response.headers.get("content-type") ?? "")) return null;
    const html = (await response.text()).slice(0, 1_500_000);
    const meta = (name: string) => html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*content=["']([^"']+)["']`, "i"))?.[1] ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${name}["']`, "i"))?.[1] ?? "";
    const title = plain(meta("og:title") || html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || url.hostname).slice(0, 160);
    const description = plain(meta("og:description") || meta("description"));
    const body = plain(html.replace(/<(script|style|noscript|svg|template)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<\/(p|div|li|h[1-6]|section|br|tr)>/gi, ". "))
      .replace(/(\.\s*){2,}/g, ". ").slice(0, 12_000);
    let image: SlideImage | null = null;
    const imageAddress = meta("og:image") || meta("twitter:image");
    if (imageAddress && Date.now() < deadline - 1_000) {
      const imageUrl = new URL(imageAddress, url);
      if ((imageUrl.protocol === "https:" || imageUrl.protocol === "http:") && publicHost(imageUrl.hostname)) {
        const file = await fetch(imageUrl, { headers: { "User-Agent": headers["User-Agent"] }, signal: AbortSignal.timeout(Math.max(1_000, deadline - Date.now())) }).catch(() => null);
        const found = file?.ok && Number(file.headers.get("content-length") ?? 0) <= MAX_IMAGE_BYTES ? usable(Buffer.from(await file.arrayBuffer())) : null;
        if (found) image = await storeSlideImage(found, `${title} (${url.hostname})`, `Image: ${url.hostname}`);
      }
    }
    const text = [description, body].filter(Boolean).join("\n");
    return text.length > 40 || image ? { url: url.toString(), title, text, image } : null;
  } catch (error) {
    console.warn("[SlideImages] couldn't read", address, error instanceof Error ? error.message : error);
    return null;
  }
}
