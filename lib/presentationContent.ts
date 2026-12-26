/**
 * Capture presentations: the saved shape of a slide deck, and how each slide is laid out.
 * Safe to import on client and server. The page preview (components/SlideView) and the
 * PowerPoint file (lib/presentationPptx) both draw `slideElements`, so they always match.
 */

import { chartNumber, formatChartValue, normalizeChart, type ChartSpec } from "@/lib/charts";

export const SLIDE_LAYOUTS = [
  { id: "title", label: "Title" },
  { id: "section", label: "Section" },
  { id: "bullets", label: "Bullets" },
  { id: "two_column", label: "Two columns" },
  { id: "stats", label: "Key numbers" },
  { id: "chart", label: "Chart" },
  { id: "steps", label: "Steps" },
  { id: "cards", label: "Cards" },
  { id: "quote", label: "Quote" },
  { id: "image", label: "Picture" },
  { id: "closing", label: "Closing" },
] as const;
export type SlideLayout = (typeof SLIDE_LAYOUTS)[number]["id"];

/** `credit` names where a picture came from (a photo's author and license, or "Illustration made with AI"). */
export type SlideImage = { url: string; width: number; height: number; alt: string; credit?: string };
export type Slide = {
  layout: SlideLayout;
  title: string;
  subtitle: string;
  bullets: string[];
  columns: Array<{ heading: string; bullets: string[] }>;
  stats: Array<{ value: string; label: string }>;
  steps: Array<{ label: string; detail: string }>;
  quote: string;
  attribution: string;
  image: SlideImage | null;
  chart: ChartSpec | null;
  notes: string;
};

/**
 * Fonts a deck may use: ones PowerPoint has on Windows and Mac, with a browser fallback of the
 * same width. `w` and `wb` are the average character width (in ems) of regular and bold text,
 * used to fit text to its box.
 */
export const FONTS = {
  arial: { label: "Arial", ppt: "Arial", css: "Arial, Helvetica, sans-serif", w: 0.54, wb: 0.59 },
  trebuchet: { label: "Trebuchet MS", ppt: "Trebuchet MS", css: "'Trebuchet MS', 'Segoe UI', Arial, sans-serif", w: 0.53, wb: 0.58 },
  verdana: { label: "Verdana", ppt: "Verdana", css: "Verdana, Geneva, sans-serif", w: 0.62, wb: 0.68 },
  georgia: { label: "Georgia", ppt: "Georgia", css: "Georgia, 'Times New Roman', serif", w: 0.55, wb: 0.61 },
  palatino: { label: "Palatino", ppt: "Palatino Linotype", css: "'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif", w: 0.53, wb: 0.58 },
  consolas: { label: "Consolas", ppt: "Consolas", css: "Consolas, Menlo, 'Courier New', monospace", w: 0.56, wb: 0.57 },
  courier: { label: "Courier New", ppt: "Courier New", css: "'Courier New', Courier, monospace", w: 0.61, wb: 0.61 },
  impact: { label: "Impact", ppt: "Impact", css: "Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif-condensed, sans-serif", w: 0.5, wb: 0.5 },
} as const;
export type FontId = keyof typeof FONTS;

/** The pattern drawn on title, section and closing slides (and a small echo of it on the others). */
export const MOTIFS = ["circles", "grid", "equalizer", "brackets", "dots", "band", "rings", "none"] as const;
export type Motif = (typeof MOTIFS)[number];

/** A deck's look. Colors are hex without "#" (what PowerPoint takes). */
export type DeckStyle = {
  label: string;
  bg: string; surface: string; ink: string; muted: string; accent: string; accent2: string;
  dark: string; onDark: string; onDarkMuted: string;
  font: FontId; headingFont: FontId; motif: Motif; corners: "round" | "square"; upper: boolean;
  /** How illustrations for this deck should look (only for a designed style). */
  imageStyle?: string;
};

export const THEMES = {
  ocean: { label: "Ocean", bg: "FFFFFF", surface: "ECFDF9", ink: "0F2F31", muted: "4B6466", accent: "0D9488", accent2: "14B8A6", dark: "0B3B3A", onDark: "FFFFFF", onDarkMuted: "B5E4DD", font: "arial", headingFont: "arial", motif: "circles", corners: "round", upper: false },
  indigo: { label: "Indigo", bg: "FFFFFF", surface: "EEF2FF", ink: "1E1B4B", muted: "4F5275", accent: "4F46E5", accent2: "818CF8", dark: "1E1B4B", onDark: "FFFFFF", onDarkMuted: "C7D2FE", font: "arial", headingFont: "trebuchet", motif: "rings", corners: "round", upper: false },
  midnight: { label: "Midnight", bg: "0F172A", surface: "1E293B", ink: "F8FAFC", muted: "B6C2D3", accent: "22D3EE", accent2: "818CF8", dark: "020617", onDark: "FFFFFF", onDarkMuted: "A5C4D4", font: "arial", headingFont: "arial", motif: "dots", corners: "round", upper: false },
  sand: { label: "Sand", bg: "FFFDF8", surface: "FBF1E1", ink: "3B2A1A", muted: "6F5B47", accent: "C2570C", accent2: "EA9A4B", dark: "4A2411", onDark: "FFFFFF", onDarkMuted: "F3D3B6", font: "arial", headingFont: "georgia", motif: "circles", corners: "round", upper: false },
  neon: { label: "Neon", bg: "07070F", surface: "14142A", ink: "EEF0FF", muted: "A9ADD6", accent: "1FF2D4", accent2: "FF3FD1", dark: "04040A", onDark: "FFFFFF", onDarkMuted: "8FF5E6", font: "arial", headingFont: "consolas", motif: "grid", corners: "square", upper: true },
  editorial: { label: "Editorial", bg: "FAF7F2", surface: "EFE8DC", ink: "1B1A17", muted: "5A554C", accent: "C8102E", accent2: "1B1A17", dark: "1B1A17", onDark: "FFFFFF", onDarkMuted: "E9DFD0", font: "georgia", headingFont: "georgia", motif: "band", corners: "square", upper: false },
  forest: { label: "Forest", bg: "F7FAF5", surface: "E5EFE0", ink: "1C2B1E", muted: "4A5D4C", accent: "2F7D32", accent2: "A3C76D", dark: "16301A", onDark: "FFFFFF", onDarkMuted: "C9E3B9", font: "trebuchet", headingFont: "trebuchet", motif: "rings", corners: "round", upper: false },
  mono: { label: "Mono", bg: "FFFFFF", surface: "F1F1F1", ink: "111111", muted: "555555", accent: "111111", accent2: "888888", dark: "111111", onDark: "FFFFFF", onDarkMuted: "CCCCCC", font: "arial", headingFont: "arial", motif: "brackets", corners: "square", upper: true },
} as const satisfies Record<string, DeckStyle>;
export type ThemeId = keyof typeof THEMES;

/** `theme` "custom" uses `style`, a look designed for this deck; `style` is kept when a preset is picked, so it can come back. */
export type Presentation = { version: 1; theme: ThemeId | "custom"; style?: DeckStyle; slides: Slide[] };

/** The look a deck is drawn in. */
export function deckStyle(presentation: Pick<Presentation, "theme" | "style">): DeckStyle {
  if (presentation.theme === "custom" && presentation.style) return presentation.style;
  return THEMES[presentation.theme as ThemeId] ?? THEMES.ocean;
}

// --- Colors -------------------------------------------------------------------

const hex = (value: unknown) => {
  const text = typeof value === "string" ? value.trim().replace(/^#/, "").toUpperCase() : "";
  if (/^[0-9A-F]{6}$/.test(text)) return text;
  return /^[0-9A-F]{3}$/.test(text) ? text.split("").map((c) => c + c).join("") : null;
};
const rgb = (color: string) => [0, 2, 4].map((at) => parseInt(color.slice(at, at + 2), 16));
/** A color `amount` (0 to 1) of the way from `a` to `b`. */
export function mixColor(a: string, b: string, amount: number) {
  const [x, y] = [rgb(a), rgb(b)];
  return x.map((value, at) => Math.round(value + (y[at] - value) * amount).toString(16).padStart(2, "0")).join("").toUpperCase();
}
function luminance(color: string) {
  const [r, g, b] = rgb(color).map((value) => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
/** `color`, moved toward black or white (whichever stands out on `on`) until it reaches `min` contrast. */
function readable(color: string, on: string, min: number) {
  if (contrastRatio(color, on) >= min) return color;
  const target = contrastRatio("FFFFFF", on) >= contrastRatio("000000", on) ? "FFFFFF" : "000000";
  for (let step = 1; step <= 20; step++) {
    const next = mixColor(color, target, step / 20);
    if (contrastRatio(next, on) >= min) return next;
  }
  return target;
}

/** A designed style from model-written or saved data, made readable; null when it isn't usable. */
export function normalizeStyle(value: unknown): DeckStyle | null {
  const raw = record(value);
  const bg = hex(raw.bg), dark = hex(raw.dark), accent = hex(raw.accent);
  if (!bg || !dark || !accent) return null;
  const darkBg = luminance(bg) < 0.18;
  const surface = hex(raw.surface) ?? mixColor(bg, darkBg ? "FFFFFF" : accent, darkBg ? 0.07 : 0.08);
  const font = (value: unknown, fallback: FontId) => (typeof value === "string" && value in FONTS ? (value as FontId) : fallback);
  const ink = readable(hex(raw.ink) ?? (darkBg ? "F5F5F5" : "141414"), surface, 7);
  return {
    label: line(raw.label ?? raw.name, 40) || "Custom",
    bg, surface, ink,
    muted: readable(hex(raw.muted) ?? mixColor(ink, bg, 0.35), bg, 4.5),
    // The accent colors bullets, big numbers and labels, so it must stand out on the page and on cards.
    accent: readable(readable(accent, bg, 3), surface, 3),
    accent2: hex(raw.accent2) ?? mixColor(accent, darkBg ? "FFFFFF" : "000000", 0.3),
    dark,
    onDark: readable(hex(raw.onDark) ?? "FFFFFF", dark, 7),
    onDarkMuted: readable(hex(raw.onDarkMuted) ?? mixColor("FFFFFF", accent, 0.3), dark, 4.5),
    font: font(raw.font, "arial"),
    headingFont: font(raw.headingFont, font(raw.font, "arial")),
    motif: MOTIFS.includes(raw.motif as Motif) ? (raw.motif as Motif) : "circles",
    corners: raw.corners === "square" ? "square" : "round",
    upper: raw.upper === true,
    ...(line(raw.imageStyle, 300) ? { imageStyle: line(raw.imageStyle, 300) } : {}),
  };
}

export const MAX_SLIDES = 40;

/** Only images in our own public Blob store, so the server never fetches arbitrary URLs. */
export function isOwnBlobImageUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith(".public.blob.vercel-storage.com") && url.pathname.startsWith("/uploads/images/");
  } catch {
    return false;
  }
}

/** One line of text. Control characters and broken emoji would make PowerPoint reject the file. */
function line(value: unknown, max: number) {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value)
    .replace(/\s+/g, " ")
    .replace(/[\u0000-\u001f\u007f\ufffe\uffff]/g, "")
    .trim()
    .slice(0, max)
    .replace(/[\uD800-\uDFFF]/gu, "")
    .trim();
}

function paragraphs(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value.split(/\r?\n/).map((item) => line(item, max)).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max).replace(/[\uD800-\uDFFF]/gu, "");
}

const list = (value: unknown) => (Array.isArray(value) ? value : []);
const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const bulletList = (value: unknown, max: number) => list(value).map((item) => line(item, 300).replace(/^[-•*]\s+/, "")).filter(Boolean).slice(0, max);

function readImage(value: unknown, images: SlideImage[]): SlideImage | null {
  // The model names a source picture by its number ("2", "picture 2" and 2 all count).
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.match(/^\s*(?:picture|image|#)?\s*(\d{1,2})\s*$/i)?.[1] ?? NaN) : NaN;
  if (Number.isInteger(number)) return images[number - 1] ?? null;
  const item = record(value);
  if (typeof item.url !== "string" || !isOwnBlobImageUrl(item.url)) return null;
  const size = (raw: unknown, fallback: number) => (typeof raw === "number" && raw >= 1 && raw <= 20_000 ? Math.round(raw) : fallback);
  const credit = line(item.credit, 200);
  return { url: item.url, width: size(item.width, 1600), height: size(item.height, 900), alt: line(item.alt, 120), ...(credit ? { credit } : {}) };
}

export function emptySlide(layout: SlideLayout = "bullets"): Slide {
  return { layout, title: "", subtitle: "", bullets: [], columns: [], stats: [], steps: [], quote: "", attribution: "", image: null, chart: null, notes: "" };
}

/** Bullets, also from the other names a model gives them, or a paragraph split into sentences. */
function readBullets(raw: Record<string, unknown>) {
  for (const key of ["bullets", "points", "items", "body", "content", "text", "description"]) {
    const value = raw[key];
    if (Array.isArray(value) && value.length) return bulletList(value, 8);
    if (typeof value === "string" && value.trim()) {
      const parts = value.includes("\n") ? value.split(/\r?\n/) : value.split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/);
      return bulletList(parts, 8);
    }
  }
  return [];
}

function normalizeSlide(value: unknown, images: SlideImage[]): Slide | null {
  const raw = record(value);
  const slide: Slide = {
    layout: SLIDE_LAYOUTS.some((item) => item.id === raw.layout) ? (raw.layout as SlideLayout) : "bullets",
    title: line(raw.title ?? raw.heading, 160),
    subtitle: line(raw.subtitle, 300),
    bullets: readBullets(raw),
    columns: list(raw.columns).slice(0, 2).map((item) => ({ heading: line(record(item).heading, 80), bullets: bulletList(record(item).bullets, 6) })).filter((item) => item.heading || item.bullets.length),
    stats: list(raw.stats).slice(0, 4).map((item) => ({ value: line(record(item).value, 24), label: line(record(item).label, 120) })).filter((item) => item.value || item.label),
    // "cards" keep their {heading, text} in the same place as steps.
    steps: (list(raw.steps).length ? list(raw.steps) : list(raw.cards)).slice(0, 5).map((item) => ({ label: line(record(item).label ?? record(item).heading, 80), detail: line(record(item).detail ?? record(item).text, 240) })).filter((item) => item.label || item.detail),
    quote: line(raw.quote, 400),
    attribution: line(raw.attribution, 120),
    image: readImage(raw.image, images),
    chart: normalizeChart(raw.chart),
    notes: paragraphs(raw.notes, 3000),
  };
  // A layout with nothing to fill it would be a blank slide: show what there is as bullets.
  const empty = { two_column: !slide.columns.length, stats: !slide.stats.length, steps: !slide.steps.length, cards: !slide.steps.length, quote: !slide.quote, image: !slide.image, chart: !slide.chart } as Partial<Record<SlideLayout, boolean>>;
  if (empty[slide.layout]) slide.layout = "bullets";
  // A bullet slide can't show a picture: make it a picture slide, so the picture isn't lost.
  if (slide.layout === "bullets" && slide.image) slide.layout = "image";
  const hasContent = slide.title || slide.subtitle || slide.bullets.length || slide.columns.length || slide.stats.length || slide.steps.length || slide.quote || slide.image || slide.chart;
  return hasContent ? slide : null;
}

/** A clean presentation from saved, edited or model-written data, or null when there are no slides. */
export function normalizePresentation(value: unknown, images: SlideImage[] = []): Presentation | null {
  const raw = record(value);
  const slides = list(raw.slides).slice(0, MAX_SLIDES).map((item) => normalizeSlide(item, images)).filter((item): item is Slide => Boolean(item));
  if (!slides.length) return null;
  const style = normalizeStyle(raw.style);
  const preset = typeof raw.theme === "string" && Object.prototype.hasOwnProperty.call(THEMES, raw.theme) ? (raw.theme as ThemeId) : null;
  const theme = preset ?? (style && (raw.theme === "custom" || raw.theme === undefined) ? "custom" : "ocean");
  return { version: 1, theme, ...(style ? { style } : {}), slides };
}

export function parsePresentation(json: string): Presentation | null {
  try {
    return normalizePresentation(JSON.parse(json));
  } catch {
    return null;
  }
}

/** The lines of text on a slide below its title. */
export function slideLines(slide: Slide): string[] {
  switch (slide.layout) {
    case "two_column": return slide.columns.flatMap((column) => [column.heading, ...column.bullets]).filter(Boolean);
    case "stats": return slide.stats.map((item) => [item.value, item.label].filter(Boolean).join(": "));
    case "steps":
    case "cards": return slide.steps.map((item) => [item.label, item.detail].filter(Boolean).join(": "));
    case "quote": return [slide.quote, slide.attribution].filter(Boolean);
    case "chart": return slide.chart ? [slide.subtitle, ...chartLines(slide.chart), ...slide.bullets].filter(Boolean) : [slide.subtitle, ...slide.bullets].filter(Boolean);
    default: return [slide.subtitle, ...slide.bullets].filter(Boolean);
  }
}

/** A chart as "Label: value" lines. */
function chartLines(chart: ChartSpec) {
  return chart.labels.map((label, at) => `${label}: ${chart.series.map((entry) => (typeof entry.values[at] === "number" ? `${chart.series.length > 1 ? `${entry.name} ` : ""}${formatChartValue(entry.values[at] as number, chart.unit, true)}` : "")).filter(Boolean).join(", ")}`);
}

/** A chart from "label: number" lines (key numbers or bullets), when there are at least two. */
function chartFromLines(lines: Array<{ label: string; value: string }>, title: string): ChartSpec | null {
  const points = lines.map((item) => ({ label: item.label, value: chartNumber(item.value) })).filter((item) => item.label && item.value !== null);
  if (points.length < 2) return null;
  const sample = lines.map((item) => item.value).join(" ");
  const unit = /\$/.test(sample) ? "$" : /%/.test(sample) ? "%" : "";
  return normalizeChart({ type: "bar", title, unit, labels: points.map((item) => item.label), series: [{ name: title || "Value", values: points.map((item) => item.value) }] });
}

/** Plain text of the whole deck, for copy, search and previews. */
export function presentationText(presentation: Presentation) {
  return presentation.slides
    .map((slide, index) => [`Slide ${index + 1}: ${slide.title || "Untitled"}`, ...slideLines(slide).map((item) => `- ${item}`), slide.notes ? `Notes: ${slide.notes}` : ""].filter(Boolean).join("\n"))
    .join("\n\n");
}

/** Switch a slide's layout, carrying its text into the new one when that has none yet. */
export function changeLayout(slide: Slide, layout: SlideLayout): Slide {
  const next = { ...slide, layout };
  const lines = slideLines(slide);
  const split = (text: string) => {
    const at = text.indexOf(": ");
    return at > 0 && at < 60 ? [text.slice(0, at), text.slice(at + 2)] : [text, ""];
  };
  if (layout === "two_column" && !slide.columns.length) {
    const half = Math.ceil(lines.length / 2);
    next.columns = [{ heading: "", bullets: lines.slice(0, half) }, { heading: "", bullets: lines.slice(half) }];
  } else if (layout === "stats" && !slide.stats.length) {
    next.stats = (lines.length ? lines : [""]).slice(0, 4).map((text) => { const [value, label] = split(text); return label ? { value, label } : { value: "", label: value }; });
  } else if ((layout === "steps" || layout === "cards") && !slide.steps.length) {
    next.steps = (lines.length ? lines : [""]).slice(0, 5).map((text) => { const [label, detail] = split(text); return { label, detail }; });
  } else if (layout === "chart" && !slide.chart) {
    const fromStats = chartFromLines(slide.stats.map((item) => ({ label: item.label, value: item.value })), slide.title);
    next.chart = fromStats ?? chartFromLines(lines.map((item) => { const [label, value] = split(item); return { label, value }; }), slide.title);
  } else if (layout === "quote" && !slide.quote) {
    next.quote = lines[0] ?? "";
  } else if (["bullets", "image", "closing"].includes(layout) && !slide.bullets.length) {
    next.bullets = slide.subtitle ? lines.filter((item) => item !== slide.subtitle) : lines;
  }
  return next;
}

// ---------------------------------------------------------------------------
// Layout: a 13.333 x 7.5 inch widescreen slide

export const SLIDE_W = 13.333;
export const SLIDE_H = 7.5;

type Box = { x: number; y: number; w: number; h: number };
export type Para = { text: string; size: number; color: string; font: FontId; bold?: boolean; italic?: boolean; bullet?: string };
export type SlideElement =
  /** `opacity` (0 to 1) lets a picture show through, as on a full-slide photo. */
  | (Box & { kind: "shape"; fill: string; shape: "rect" | "round" | "circle"; opacity?: number })
  | (Box & { kind: "text"; paras: Para[]; align: "left" | "center"; valign: "top" | "middle"; gap: number })
  /** "cover" fills the box and crops the picture's edges; "contain" (the box already has its shape) shows all of it. */
  | (Box & { kind: "image"; src: string; alt: string; fit: "contain" | "cover"; /** The picture's own height / width. */ aspect: number })
  | (Box & { kind: "chart"; chart: ChartSpec; dark: boolean; surface: string; ink: string; muted: string });

const M = 0.8;
const CONTENT_W = SLIDE_W - M * 2;

type Measure = { factor: number; gap?: number; bullet?: boolean };

/** The largest size (points) at which these paragraphs fit the box, from the font's average width. */
function fit(texts: string[], w: number, h: number, max: number, min: number, options: Measure) {
  const longestWord = Math.max(0, ...texts.flatMap((text) => text.split(" ").map((word) => word.length)));
  for (let size = max; size > min; size -= 1) {
    const { height, perLine } = measure(texts, w, size, options);
    if (height <= h && longestWord <= perLine) return size;
  }
  return min;
}

function measure(texts: string[], w: number, size: number, options: Measure) {
  const width = w - (options.bullet ? (size * 1.1) / 72 : 0);
  const perLine = Math.max(4, Math.floor((width * 72) / (size * options.factor)));
  const lines = texts.reduce((sum, text) => sum + Math.max(1, Math.ceil(text.length / perLine)), 0);
  return { perLine, height: (lines * size * 1.2 + Math.max(0, texts.length - 1) * (options.gap ?? 0)) / 72 };
}

/** Whether a slide has anything below its title. */
function hasBody(slide: Slide) {
  return Boolean(slide.subtitle || slide.bullets.length || slide.columns.length || slide.stats.length || slide.steps.length || slide.quote || slide.image || slide.chart);
}

export function slideElements(slide: Slide, theme: ThemeId | DeckStyle, index: number): { background: string; elements: SlideElement[] } {
  const t: DeckStyle = typeof theme === "string" ? (THEMES[theme] ?? THEMES.ocean) : theme;
  const head = FONTS[t.headingFont];
  const body = FONTS[t.font];
  const headFactor = (t.headingFont === "impact" ? head.w : head.wb) * (t.upper ? 1.16 : 1);
  const elements: SlideElement[] = [];
  const round = t.corners === "square" ? "rect" : "round";
  const shape = (box: Box, fill: string, kind: "rect" | "round" | "circle" = "rect", opacity?: number) =>
    elements.push({ kind: "shape", ...box, fill, shape: kind === "round" ? round : kind, ...(opacity !== undefined ? { opacity } : {}) });
  const text = (box: Box, paras: Para[], options: { align?: "left" | "center"; valign?: "top" | "middle"; gap?: number } = {}) => {
    const filled = paras.filter((para) => para.text);
    if (filled.length) elements.push({ kind: "text", ...box, paras: filled, align: options.align ?? "left", valign: options.valign ?? "top", gap: options.gap ?? 0 });
  };
  /** One paragraph sized to its box; `heading` uses the heading font (and capitals, when the style has them). */
  const one = (box: Box, value: string, color: string, max: number, min: number, options: { heading?: boolean; bold?: boolean; italic?: boolean; align?: "left" | "center"; valign?: "top" | "middle" } = {}) => {
    const shown = options.heading && t.upper ? value.toUpperCase() : value;
    const bold = options.heading ? t.headingFont !== "impact" : options.bold;
    const factor = options.heading ? headFactor : bold ? body.wb : body.w;
    text(box, [{ text: shown, size: fit([shown], box.w, box.h, max, min, { factor }), color, font: options.heading ? t.headingFont : t.font, bold, italic: options.italic }], options);
  };
  const bullets = (box: Box, items: string[], color: string, max: number, min = 11) => {
    const gap = items.length > 5 ? 7 : items.length > 3 ? 14 : 20;
    const size = fit(items, box.w, box.h, max, min, { factor: body.w, gap, bullet: true });
    text(box, items.map((item) => ({ text: item, size, color, font: t.font, bullet: t.accent })), { gap });
  };
  const pageNumber = (color: string) => text({ x: SLIDE_W - M - 0.8, y: 6.92, w: 0.8, h: 0.3 }, [{ text: String(index + 1), size: 11, color, font: t.font }], { align: "center", valign: "middle" });

  // Title, section and closing slides: dark, with the style's pattern or a picture on the right.
  if (slide.layout === "title" || slide.layout === "section" || slide.layout === "closing") {
    const pictureX = 7.35;
    // On the dark background an accent as dark as it (as in Mono) gives way to the light text color.
    const glow = onDarkAccent(t);
    if (slide.image) {
      elements.push({ kind: "image", src: slide.image.url, alt: slide.image.alt, fit: "cover", aspect: slide.image.height / slide.image.width, x: pictureX, y: 0, w: SLIDE_W - pictureX, h: SLIDE_H });
      shape({ x: pictureX - 0.06, y: 0, w: 0.06, h: SLIDE_H }, glow.accent);
      if (slide.image.credit) one({ x: M, y: 6.95, w: pictureX - M - 0.3, h: 0.35 }, slide.image.credit, t.onDarkMuted, 10, 8, { valign: "middle" });
    } else {
      darkMotif({ ...t, ...glow }, shape);
    }
    const withList = slide.layout === "closing" && slide.bullets.length > 0;
    // Text stays clear of the picture or the pattern; only the corner circles leave room for more.
    const narrow = Boolean(slide.image) || !["circles", "none"].includes(t.motif);
    const w = narrow ? pictureX - M - 0.5 : 9.1;
    const top = withList ? 0.95 : narrow ? 2.05 : 2.35;
    const titleH = withList ? 1.15 : narrow ? 2.4 : 1.9;
    shape({ x: M, y: top, w: 1.1, h: 0.09 }, glow.accent);
    one({ x: M, y: top + 0.3, w, h: titleH }, slide.title, t.onDark, slide.layout === "title" ? 48 : 42, 22, { heading: true, valign: "top" });
    const below = top + (withList ? 1.55 : titleH + 0.5);
    if (withList) {
      if (slide.subtitle) one({ x: M, y: below, w, h: 0.7 }, slide.subtitle, t.onDarkMuted, 20, 12);
      const y = below + (slide.subtitle ? 0.85 : 0.1);
      bullets({ x: M, y, w: narrow ? w : 9.6, h: 6.75 - y }, slide.bullets, t.onDark, 26, 9);
    } else {
      one({ x: M, y: below, w, h: Math.min(1.5, 6.8 - below) }, slide.subtitle || slide.bullets.join(" · "), t.onDarkMuted, 22, 12);
    }
    return { background: t.dark, elements };
  }

  // A found photo or illustration with nothing but a title fills the slide, the title over it.
  if (slide.layout === "image" && slide.image?.credit && !slide.bullets.length) {
    elements.push({ kind: "image", src: slide.image.url, alt: slide.image.alt, fit: "cover", aspect: slide.image.height / slide.image.width, x: 0, y: 0, w: SLIDE_W, h: SLIDE_H });
    // A shade that deepens toward the bottom, where the title sits.
    shape({ x: 0, y: 0, w: SLIDE_W, h: SLIDE_H }, t.dark, "rect", 0.15);
    for (const [y, opacity] of [[2.9, 0.2], [3.6, 0.3], [4.3, 0.5]] as const) shape({ x: 0, y, w: SLIDE_W, h: SLIDE_H - y }, t.dark, "rect", opacity);
    shape({ x: M, y: 4.45, w: 1.1, h: 0.09 }, onDarkAccent(t).accent);
    one({ x: M, y: 4.75, w: 10.5, h: 1.35 }, slide.title, t.onDark, 40, 20, { heading: true, valign: "top" });
    if (slide.subtitle) one({ x: M, y: 6.15, w: 10.5, h: 0.55 }, slide.subtitle, t.onDarkMuted, 18, 11);
    one({ x: M, y: 6.95, w: 9, h: 0.3 }, slide.image.credit, t.onDarkMuted, 10, 8, { valign: "middle" });
    return { background: t.dark, elements };
  }

  // Only a title: a big statement, never a blank slide.
  if (!hasBody(slide) || (slide.layout === "bullets" && !slide.bullets.length && !slide.subtitle)) {
    lightMotif(t, shape);
    shape({ x: M, y: 2.2, w: 1.1, h: 0.09 }, t.accent);
    one({ x: M, y: 2.55, w: 11, h: 3.1 }, slide.title, t.ink, 58, 24, { heading: true, valign: "top" });
    pageNumber(t.muted);
    return { background: t.surface, elements };
  }

  // A quote beside a picture.
  if (slide.layout === "quote" && slide.image) {
    elements.push({ kind: "image", src: slide.image.url, alt: slide.image.alt, fit: "cover", aspect: slide.image.height / slide.image.width, x: 0, y: 0, w: 5.2, h: SLIDE_H });
    const x = 5.9;
    const w = SLIDE_W - x - M;
    if (slide.title) one({ x, y: 0.7, w, h: 0.9 }, slide.title, t.ink, 28, 16, { heading: true, valign: "middle" });
    shape({ x, y: 2.1, w: 0.09, h: 3.2 }, t.accent);
    one({ x: x + 0.45, y: 2.1, w: w - 0.45, h: 2.6 }, slide.quote, t.ink, 30, 14, { italic: true, valign: "middle" });
    one({ x: x + 0.45, y: 4.85, w: w - 0.45, h: 0.5 }, slide.attribution, t.muted, 18, 11, { valign: "middle" });
    if (slide.image.credit) one({ x, y: 6.95, w: w - 1, h: 0.3 }, slide.image.credit, t.muted, 10, 8, { valign: "middle" });
    pageNumber(t.muted);
    return { background: t.bg, elements };
  }

  lightMotif(t, shape);
  one({ x: M, y: 0.55, w: CONTENT_W, h: 0.95 }, slide.title, t.ink, 34, 20, { heading: true, valign: "middle" });
  let y = 1.75;
  if (slide.subtitle && slide.layout !== "quote") {
    one({ x: M, y: 1.52, w: CONTENT_W, h: 0.6 }, slide.subtitle, t.muted, 18, 11);
    y = 2.3;
  }
  const h = 6.75 - y;

  if (slide.layout === "two_column") {
    const gap = 0.45;
    const w = slide.columns.length > 1 ? (CONTENT_W - gap) / 2 : CONTENT_W;
    const inner = w - 0.8;
    const headed = slide.columns.some((column) => column.heading);
    const bodyH = h - (headed ? 1.35 : 0.7);
    // Both columns use one text size, so they read as a pair.
    const size = Math.min(...slide.columns.map((column) => fit(column.bullets, inner, bodyH, 22, 8, { factor: body.w, gap: 12, bullet: true })));
    // The cards are as tall as their text needs, so short lists don't sit in empty boxes.
    const needed = Math.max(...slide.columns.map((column) => measure(column.bullets, inner, size, { factor: body.w, gap: 12, bullet: true }).height));
    const cardH = Math.min(h, Math.max(3.2, needed + (headed ? 1.6 : 0.9)));
    slide.columns.forEach((column, at) => {
      const x = M + at * (w + gap);
      shape({ x, y, w, h: cardH }, t.surface, "round");
      if (headed) one({ x: x + 0.4, y: y + 0.32, w: inner, h: 0.55 }, column.heading, t.accent, 20, 12, { heading: true, valign: "middle" });
      text({ x: x + 0.4, y: y + (headed ? 1.05 : 0.35), w: inner, h: bodyH }, column.bullets.map((item) => ({ text: item, size, color: t.ink, font: t.font, bullet: t.accent })), { gap: 12 });
    });
  } else if (slide.layout === "stats") {
    const gap = 0.4;
    const w = (CONTENT_W - gap * (slide.stats.length - 1)) / slide.stats.length;
    const cardH = Math.min(h, slide.stats.some((item) => item.label.length > 40) ? 3.8 : 3);
    const top = y + (h - cardH) / 2.6;
    const size = Math.min(...slide.stats.map((item) => fit([item.value || "0"], w - 0.5, 1.2, 54, 18, { factor: headFactor })));
    const labelSize = Math.min(...slide.stats.map((item) => fit([item.label], w - 0.5, cardH - 2.1, 20, 9, { factor: body.w })));
    slide.stats.forEach((item, at) => {
      const x = M + at * (w + gap);
      shape({ x, y: top, w, h: cardH }, t.surface, "round");
      text({ x: x + 0.25, y: top + 0.45, w: w - 0.5, h: 1.2 }, [{ text: item.value, size, color: t.accent, font: t.headingFont, bold: t.headingFont !== "impact" }], { align: "center", valign: "middle" });
      text({ x: x + 0.25, y: top + 1.8, w: w - 0.5, h: cardH - 2.1 }, [{ text: item.label, size: labelSize, color: t.ink, font: t.font }], { align: "center" });
    });
  } else if (slide.layout === "steps") {
    const gap = 0.18;
    const rowH = Math.min(1.25, (h - gap * (slide.steps.length - 1)) / slide.steps.length);
    const dot = Math.min(0.6, rowH - 0.2);
    const labelW = 3.5;
    const x = M + 0.25 + dot + 0.3;
    const detailX = x + labelW + 0.3;
    const detailW = M + CONTENT_W - 0.3 - detailX;
    const labelSize = Math.min(...slide.steps.map((item) => fit([item.label], item.detail ? labelW : labelW + detailW, rowH - 0.15, 20, 10, { factor: body.wb })));
    const detailSize = Math.min(...slide.steps.map((item) => fit([item.detail], detailW, rowH - 0.15, 17, 9, { factor: body.w })));
    slide.steps.forEach((item, at) => {
      const top = y + at * (rowH + gap);
      shape({ x: M, y: top, w: CONTENT_W, h: rowH }, t.surface, "round");
      shape({ x: M + 0.25, y: top + (rowH - dot) / 2, w: dot, h: dot }, t.accent, t.corners === "square" ? "rect" : "circle");
      text({ x: M + 0.25, y: top + (rowH - dot) / 2, w: dot, h: dot }, [{ text: String(at + 1), size: 16, color: readable(t.bg, t.accent, 3), font: t.headingFont, bold: true }], { align: "center", valign: "middle" });
      text({ x, y: top + 0.05, w: item.detail ? labelW : labelW + detailW, h: rowH - 0.1 }, [{ text: item.label, size: labelSize, color: t.ink, font: t.font, bold: true }], { valign: "middle" });
      text({ x: detailX, y: top + 0.05, w: detailW, h: rowH - 0.1 }, [{ text: item.detail, size: detailSize, color: t.muted, font: t.font }], { valign: "middle" });
    });
  } else if (slide.layout === "cards") {
    // Side by side, each with an accent edge, a heading and a few lines.
    const cards = slide.steps.slice(0, 4);
    const gap = 0.35;
    const w = (CONTENT_W - gap * (cards.length - 1)) / cards.length;
    const inner = w - 0.6;
    const heads = cards.map((item) => (t.upper ? item.label.toUpperCase() : item.label));
    const headSize = Math.min(...heads.map((value) => fit([value || "x"], inner, 0.95, 22, 12, { factor: headFactor })));
    const textSize = Math.min(...cards.map((item) => fit([item.detail || "x"], inner, h - 1.85, 22, 10, { factor: body.w })));
    const needed = Math.max(...cards.map((item) => measure([item.detail || "x"], inner, textSize, { factor: body.w }).height));
    // Tall enough to hold the slide, centred in the space under the title.
    const cardH = Math.min(h, Math.max(3.6, needed + 2));
    const top = y + (h - cardH) / 2.5;
    cards.forEach((item, at) => {
      const x = M + at * (w + gap);
      shape({ x, y: top, w, h: cardH }, t.surface, "round");
      shape({ x, y: top, w, h: 0.09 }, at % 2 ? t.accent2 : t.accent);
      text({ x: x + 0.3, y: top + 0.45, w: inner, h: 0.95 }, [{ text: heads[at], size: headSize, color: t.ink, font: t.headingFont, bold: t.headingFont !== "impact" }], { valign: "top" });
      text({ x: x + 0.3, y: top + 1.55, w: inner, h: cardH - 1.8 }, [{ text: item.detail, size: textSize, color: t.muted, font: t.font }]);
    });
  } else if (slide.layout === "quote") {
    shape({ x: M, y: 2, w: CONTENT_W, h: 4.4 }, t.surface, "round");
    shape({ x: M + 0.6, y: 2.6, w: 0.09, h: 3.2 }, t.accent);
    one({ x: M + 1.05, y: 2.6, w: CONTENT_W - 1.8, h: 2.4 }, slide.quote, t.ink, 30, 14, { italic: true, valign: "middle" });
    one({ x: M + 1.05, y: 5.2, w: CONTENT_W - 1.8, h: 0.6 }, slide.attribution, t.muted, 18, 11, { valign: "middle" });
  } else if (slide.layout === "chart") {
    // The chart sits on a card; a few takeaways, when there are any, go beside it.
    const side = slide.bullets.length ? 4.1 : 0;
    const cardX = M + (side ? side + 0.4 : 0);
    const cardW = CONTENT_W - (side ? side + 0.4 : 0);
    shape({ x: cardX, y, w: cardW, h }, t.surface, "round");
    // Read again: while it is being edited the chart may be half typed.
    const chart = slide.chart ? normalizeChart(slide.chart) : null;
    if (chart) elements.push({ kind: "chart", chart, dark: luminance(t.surface) < 0.25, surface: t.surface, ink: t.ink, muted: t.muted, x: cardX + 0.3, y: y + 0.25, w: cardW - 0.6, h: h - 0.5 });
    else one({ x: cardX + 0.4, y: y + 0.4, w: cardW - 0.8, h: h - 0.8 }, "Add the chart's numbers in the editor.", t.muted, 18, 11, { align: "center", valign: "middle" });
    if (side) bullets({ x: M, y: y + 0.15, w: side, h: h - 0.15 }, slide.bullets, t.ink, 24, 12);
  } else if (slide.layout === "image" && slide.image) {
    const boxW = slide.bullets.length ? 6.4 : CONTENT_W;
    const credit = slide.image.credit ? 0.35 : 0;
    const scale = Math.min(boxW / slide.image.width, (h - 0.1 - credit) / slide.image.height);
    const w = slide.image.width * scale;
    const imageH = slide.image.height * scale;
    const left = SLIDE_W - M - boxW;
    const top = slide.bullets.length ? y + 0.1 : y + (h - credit - imageH) / 2;
    elements.push({ kind: "image", src: slide.image.url, alt: slide.image.alt, fit: "contain", aspect: slide.image.height / slide.image.width, x: left + (boxW - w) / 2, y: top, w, h: imageH });
    if (slide.image.credit) one({ x: left + (boxW - w) / 2, y: top + imageH + 0.05, w, h: 0.3 }, slide.image.credit, t.muted, 10, 8, { valign: "middle" });
    if (slide.bullets.length) bullets({ x: M, y: y + 0.1, w: CONTENT_W - boxW - 0.5, h: h - 0.1 }, slide.bullets, t.ink, 20, 10);
  } else {
    bullets({ x: M, y: y + 0.15, w: CONTENT_W, h: h - 0.15 }, slide.bullets, t.ink, 28, 10);
  }
  pageNumber(t.muted);
  return { background: t.bg, elements };
}

type DrawShape = (box: Box, fill: string, kind?: "rect" | "round" | "circle", opacity?: number) => void;

/** The accents to use on the dark background: one too close to it gives way to the light text colors. */
function onDarkAccent(t: DeckStyle) {
  const accent = contrastRatio(t.accent, t.dark) >= 2 ? t.accent : t.onDarkMuted;
  const accent2 = contrastRatio(t.accent2, t.dark) >= 2 && t.accent2 !== accent ? t.accent2 : mixColor(accent, t.dark, 0.45);
  return { accent, accent2 };
}

/** Bar heights for the equalizer pattern: fixed, so every render of a slide matches. */
const LEVELS = [0.42, 0.7, 0.3, 0.86, 0.58, 1, 0.5, 0.78, 0.36, 0.64, 0.46];

/** The style's pattern on the right of a dark slide (x from about 7.6 to the edge). */
function darkMotif(t: DeckStyle, shape: DrawShape) {
  const faint = mixColor(t.dark, t.accent, 0.28);
  switch (t.motif) {
    case "circles":
      shape({ x: SLIDE_W - 3.1, y: -1.5, w: 4.6, h: 4.6 }, t.accent, "circle");
      shape({ x: SLIDE_W - 1.75, y: 2.35, w: 1.1, h: 1.1 }, t.onDarkMuted, "circle");
      return;
    case "grid": {
      // A perspective-free wireframe: thin lines, a few lit cells, a scan line.
      for (let x = 8.0; x < SLIDE_W; x += 0.62) shape({ x, y: 0, w: 0.018, h: SLIDE_H }, faint);
      for (let y = 0.4; y < SLIDE_H; y += 0.62) shape({ x: 8.0, y, w: SLIDE_W - 8.0, h: 0.018 }, faint);
      for (const [col, row, color] of [[2, 2, t.accent], [5, 4, t.accent2], [3, 7, t.accent], [7, 1, t.accent2], [6, 9, t.accent]] as const) {
        shape({ x: 8.0 + col * 0.62 + 0.1, y: 0.4 + row * 0.62 + 0.1, w: 0.42, h: 0.42 }, color);
      }
      shape({ x: 8.0, y: 5.36, w: SLIDE_W - 8.0, h: 0.05 }, t.accent);
      return;
    }
    case "equalizer": {
      const w = 0.3, gap = 0.13, base = 6.9;
      LEVELS.forEach((level, at) => {
        const h = 0.6 + level * 4.6;
        shape({ x: 8.15 + at * (w + gap), y: base - h, w, h }, at % 3 === 1 ? t.accent2 : t.accent, "rect");
      });
      shape({ x: 7.95, y: base + 0.08, w: SLIDE_W - 7.95 - 0.4, h: 0.04 }, faint);
      return;
    }
    case "brackets": {
      // Viewfinder corners around a target.
      const [l, r, top, bottom, len, k] = [8.3, 12.7, 1.3, 6.2, 0.8, 0.07];
      for (const [x, y, dx, dy] of [[l, top, 1, 1], [r, top, -1, 1], [l, bottom, 1, -1], [r, bottom, -1, -1]] as const) {
        shape({ x: dx > 0 ? x : x - len, y: dy > 0 ? y : y - k, w: len, h: k }, t.accent);
        shape({ x: dx > 0 ? x : x - k, y: dy > 0 ? y : y - len, w: k, h: len }, t.accent);
      }
      const [cx, cy] = [(l + r) / 2, (top + bottom) / 2];
      shape({ x: cx - 1.4, y: cy - 0.01, w: 2.8, h: 0.02 }, faint);
      shape({ x: cx - 0.01, y: cy - 1.4, w: 0.02, h: 2.8 }, faint);
      shape({ x: cx - 0.55, y: cy - 0.55, w: 1.1, h: 1.1 }, faint, "circle");
      shape({ x: cx - 0.42, y: cy - 0.42, w: 0.84, h: 0.84 }, t.dark, "circle");
      shape({ x: cx - 0.16, y: cy - 0.16, w: 0.32, h: 0.32 }, t.accent2, "circle");
      return;
    }
    case "dots":
      for (let row = 0; row < 11; row++) {
        for (let col = 0; col < 9; col++) {
          const lit = (row * 7 + col * 3) % 11 === 0;
          const fade = Math.min(1, (col + 1) / 9 + 0.15);
          shape({ x: 8.2 + col * 0.55, y: 0.6 + row * 0.6, w: 0.13, h: 0.13 }, lit ? t.accent2 : mixColor(t.dark, t.accent, 0.2 + fade * 0.6), "circle");
        }
      }
      return;
    case "band":
      shape({ x: 9.9, y: 0, w: SLIDE_W - 9.9, h: SLIDE_H }, t.accent);
      shape({ x: 9.55, y: 0, w: 0.12, h: SLIDE_H }, t.accent2 === t.dark ? t.onDarkMuted : t.accent2);
      return;
    case "rings":
      [4.6, 3.6, 2.6, 1.6].forEach((size, at) => {
        shape({ x: 11.4 - size / 2, y: 3.75 - size / 2, w: size, h: size }, at % 2 ? t.dark : mixColor(t.dark, t.accent, 0.35 + at * 0.15), "circle");
      });
      shape({ x: 11.4 - 0.5, y: 3.75 - 0.5, w: 1, h: 1 }, t.accent, "circle");
      shape({ x: 12.4, y: 0.9, w: 0.4, h: 0.4 }, t.accent2, "circle");
      return;
    default:
      return;
  }
}

/** A small echo of the pattern on the other slides, kept clear of the text. */
function lightMotif(t: DeckStyle, shape: DrawShape) {
  switch (t.motif) {
    case "grid":
      shape({ x: 0, y: 0, w: SLIDE_W, h: 0.06 }, t.accent);
      shape({ x: M, y: 7.12, w: 0.6, h: 0.05 }, t.accent2);
      shape({ x: M + 0.7, y: 7.12, w: 0.2, h: 0.05 }, t.accent);
      return;
    case "equalizer":
      [0.16, 0.3, 0.22, 0.38, 0.26].forEach((h, at) => shape({ x: M + at * 0.16, y: 7.2 - h, w: 0.1, h }, at % 2 ? t.accent2 : t.accent));
      return;
    case "brackets":
      for (const [x, y, dx, dy] of [[0.3, 0.3, 1, 1], [SLIDE_W - 0.3, SLIDE_H - 0.3, -1, -1]] as const) {
        shape({ x: dx > 0 ? x : x - 0.5, y: dy > 0 ? y : y - 0.05, w: 0.5, h: 0.05 }, t.accent);
        shape({ x: dx > 0 ? x : x - 0.05, y: dy > 0 ? y : y - 0.5, w: 0.05, h: 0.5 }, t.accent);
      }
      return;
    case "dots":
      for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) shape({ x: 0.22 + col * 0.16, y: 0.62 + row * 0.16, w: 0.07, h: 0.07 }, row === col ? t.accent2 : t.accent, "circle");
      return;
    case "band":
      shape({ x: 0, y: 0, w: SLIDE_W, h: 0.2 }, t.accent);
      return;
    case "none":
      return;
    default:
      shape({ x: 0, y: 0, w: 0.2, h: SLIDE_H }, t.accent);
  }
}
