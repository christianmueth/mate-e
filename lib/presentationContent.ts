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

/** Slide colors, as hex without "#" (what PowerPoint takes). */
export const THEMES = {
  ocean: { label: "Ocean", bg: "FFFFFF", surface: "ECFDF9", ink: "0F2F31", muted: "4B6466", accent: "0D9488", dark: "0B3B3A", onDark: "FFFFFF", onDarkMuted: "B5E4DD" },
  indigo: { label: "Indigo", bg: "FFFFFF", surface: "EEF2FF", ink: "1E1B4B", muted: "4F5275", accent: "4F46E5", dark: "1E1B4B", onDark: "FFFFFF", onDarkMuted: "C7D2FE" },
  midnight: { label: "Midnight", bg: "0F172A", surface: "1E293B", ink: "F8FAFC", muted: "B6C2D3", accent: "22D3EE", dark: "020617", onDark: "FFFFFF", onDarkMuted: "A5C4D4" },
  sand: { label: "Sand", bg: "FFFDF8", surface: "FBF1E1", ink: "3B2A1A", muted: "6F5B47", accent: "C2570C", dark: "4A2411", onDark: "FFFFFF", onDarkMuted: "F3D3B6" },
} as const;
export type ThemeId = keyof typeof THEMES;

export type Presentation = { version: 1; theme: ThemeId; slides: Slide[] };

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
  // The model names a source picture by its number.
  if (typeof value === "number") return images[value - 1] ?? null;
  const item = record(value);
  if (typeof item.url !== "string" || !isOwnBlobImageUrl(item.url)) return null;
  const size = (raw: unknown, fallback: number) => (typeof raw === "number" && raw >= 1 && raw <= 20_000 ? Math.round(raw) : fallback);
  const credit = line(item.credit, 200);
  return { url: item.url, width: size(item.width, 1600), height: size(item.height, 900), alt: line(item.alt, 120), ...(credit ? { credit } : {}) };
}

export function emptySlide(layout: SlideLayout = "bullets"): Slide {
  return { layout, title: "", subtitle: "", bullets: [], columns: [], stats: [], steps: [], quote: "", attribution: "", image: null, chart: null, notes: "" };
}

function normalizeSlide(value: unknown, images: SlideImage[]): Slide | null {
  const raw = record(value);
  const slide: Slide = {
    layout: SLIDE_LAYOUTS.some((item) => item.id === raw.layout) ? (raw.layout as SlideLayout) : "bullets",
    title: line(raw.title, 160),
    subtitle: line(raw.subtitle, 300),
    bullets: bulletList(raw.bullets, 8),
    columns: list(raw.columns).slice(0, 2).map((item) => ({ heading: line(record(item).heading, 80), bullets: bulletList(record(item).bullets, 6) })).filter((item) => item.heading || item.bullets.length),
    stats: list(raw.stats).slice(0, 4).map((item) => ({ value: line(record(item).value, 24), label: line(record(item).label, 120) })).filter((item) => item.value || item.label),
    steps: list(raw.steps).slice(0, 5).map((item) => ({ label: line(record(item).label, 80), detail: line(record(item).detail, 200) })).filter((item) => item.label || item.detail),
    quote: line(raw.quote, 400),
    attribution: line(raw.attribution, 120),
    image: readImage(raw.image, images),
    chart: normalizeChart(raw.chart),
    notes: paragraphs(raw.notes, 3000),
  };
  // A layout with nothing to fill it would be a blank slide: show what there is as bullets.
  const empty = { two_column: !slide.columns.length, stats: !slide.stats.length, steps: !slide.steps.length, quote: !slide.quote, image: !slide.image, chart: !slide.chart } as Partial<Record<SlideLayout, boolean>>;
  if (empty[slide.layout]) slide.layout = "bullets";
  const hasContent = slide.title || slide.subtitle || slide.bullets.length || slide.columns.length || slide.stats.length || slide.steps.length || slide.quote || slide.image || slide.chart;
  return hasContent ? slide : null;
}

/** A clean presentation from saved, edited or model-written data, or null when there are no slides. */
export function normalizePresentation(value: unknown, images: SlideImage[] = []): Presentation | null {
  const raw = record(value);
  const slides = list(raw.slides).slice(0, MAX_SLIDES).map((item) => normalizeSlide(item, images)).filter((item): item is Slide => Boolean(item));
  if (!slides.length) return null;
  const theme = typeof raw.theme === "string" && Object.prototype.hasOwnProperty.call(THEMES, raw.theme) ? (raw.theme as ThemeId) : "ocean";
  return { version: 1, theme, slides };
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
    case "steps": return slide.steps.map((item) => [item.label, item.detail].filter(Boolean).join(": "));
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
  } else if (layout === "steps" && !slide.steps.length) {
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
export type Para = { text: string; size: number; color: string; bold?: boolean; italic?: boolean; bullet?: string };
export type SlideElement =
  | (Box & { kind: "shape"; fill: string; shape: "rect" | "round" | "circle" })
  | (Box & { kind: "text"; paras: Para[]; align: "left" | "center"; valign: "top" | "middle"; gap: number })
  /** "cover" fills the box and crops the picture's edges; "contain" (the box already has its shape) shows all of it. */
  | (Box & { kind: "image"; src: string; alt: string; fit: "contain" | "cover"; /** The picture's own height / width. */ aspect: number })
  | (Box & { kind: "chart"; chart: ChartSpec; dark: boolean; surface: string; ink: string; muted: string });

const M = 0.8;
const CONTENT_W = SLIDE_W - M * 2;

/** The largest size (points) at which these paragraphs fit the box, from an estimate of Arial's width. */
function fit(texts: string[], w: number, h: number, max: number, min: number, options: { bold?: boolean; gap?: number; bullet?: boolean } = {}) {
  const longestWord = Math.max(0, ...texts.flatMap((text) => text.split(" ").map((word) => word.length)));
  for (let size = max; size > min; size -= 1) {
    const { height, perLine } = measure(texts, w, size, options);
    if (height <= h && longestWord <= perLine) return size;
  }
  return min;
}

function measure(texts: string[], w: number, size: number, options: { bold?: boolean; gap?: number; bullet?: boolean }) {
  const width = w - (options.bullet ? (size * 1.1) / 72 : 0);
  const perLine = Math.max(4, Math.floor((width * 72) / (size * (options.bold ? 0.59 : 0.54))));
  const lines = texts.reduce((sum, text) => sum + Math.max(1, Math.ceil(text.length / perLine)), 0);
  return { perLine, height: (lines * size * 1.2 + Math.max(0, texts.length - 1) * (options.gap ?? 0)) / 72 };
}

export function slideElements(slide: Slide, themeId: ThemeId, index: number): { background: string; elements: SlideElement[] } {
  const t = THEMES[themeId];
  const dark = slide.layout === "title" || slide.layout === "section" || slide.layout === "closing";
  const elements: SlideElement[] = [];
  const shape = (box: Box, fill: string, kind: "rect" | "round" | "circle" = "rect") => elements.push({ kind: "shape", ...box, fill, shape: kind });
  const text = (box: Box, paras: Para[], options: { align?: "left" | "center"; valign?: "top" | "middle"; gap?: number } = {}) => {
    const filled = paras.filter((para) => para.text);
    if (filled.length) elements.push({ kind: "text", ...box, paras: filled, align: options.align ?? "left", valign: options.valign ?? "top", gap: options.gap ?? 0 });
  };
  const one = (box: Box, value: string, color: string, max: number, min: number, options: { bold?: boolean; italic?: boolean; align?: "left" | "center"; valign?: "top" | "middle" } = {}) =>
    text(box, [{ text: value, size: fit([value], box.w, box.h, max, min, options), color, bold: options.bold, italic: options.italic }], options);
  const bullets = (box: Box, items: string[], color: string, max: number, min = 11) => {
    const gap = items.length > 5 ? 7 : items.length > 3 ? 14 : 20;
    const size = fit(items, box.w, box.h, max, min, { gap, bullet: true });
    text(box, items.map((item) => ({ text: item, size, color, bullet: t.accent })), { gap });
  };

  if (dark) {
    // A picture fills the right side of the slide; without one, the theme's circles.
    const pictureX = 7.35;
    if (slide.image) {
      elements.push({ kind: "image", src: slide.image.url, alt: slide.image.alt, fit: "cover", aspect: slide.image.height / slide.image.width, x: pictureX, y: 0, w: SLIDE_W - pictureX, h: SLIDE_H });
      shape({ x: pictureX - 0.06, y: 0, w: 0.06, h: SLIDE_H }, t.accent);
      if (slide.image.credit) one({ x: M, y: 6.95, w: pictureX - M - 0.3, h: 0.35 }, slide.image.credit, t.onDarkMuted, 10, 8, { valign: "middle" });
    } else {
      shape({ x: SLIDE_W - 3.1, y: -1.5, w: 4.6, h: 4.6 }, t.accent, "circle");
      shape({ x: SLIDE_W - 1.75, y: 2.35, w: 1.1, h: 1.1 }, t.onDarkMuted, "circle");
    }
    const withList = slide.layout === "closing" && slide.bullets.length > 0;
    const top = withList ? 0.95 : 2.35;
    shape({ x: M, y: top, w: 1.1, h: 0.09 }, t.accent);
    const w = slide.image ? pictureX - M - 0.5 : 9.1;
    one({ x: M, y: top + 0.3, w, h: withList ? 1.15 : 1.9 }, slide.title, t.onDark, slide.layout === "title" ? 48 : 42, 22, { bold: true, valign: "top" });
    const below = top + (withList ? 1.55 : 2.35);
    if (withList) {
      if (slide.subtitle) one({ x: M, y: below, w, h: 0.7 }, slide.subtitle, t.onDarkMuted, 20, 12);
      const y = below + (slide.subtitle ? 0.85 : 0.1);
      bullets({ x: M, y, w: slide.image ? w : 9.6, h: 6.75 - y }, slide.bullets, t.onDark, 26, 9);
    } else {
      one({ x: M, y: below, w, h: 1.5 }, slide.subtitle || slide.bullets.join(" · "), t.onDarkMuted, 22, 12);
    }
    return { background: t.dark, elements };
  }

  shape({ x: 0, y: 0, w: 0.2, h: SLIDE_H }, t.accent);
  one({ x: M, y: 0.55, w: CONTENT_W, h: 0.95 }, slide.title, t.ink, 34, 20, { bold: true, valign: "middle" });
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
    const size = Math.min(...slide.columns.map((column) => fit(column.bullets, inner, bodyH, 22, 8, { gap: 12, bullet: true })));
    // The cards are as tall as their text needs, so short lists don't sit in empty boxes.
    const needed = Math.max(...slide.columns.map((column) => measure(column.bullets, inner, size, { gap: 12, bullet: true }).height));
    const cardH = Math.min(h, Math.max(3.2, needed + (headed ? 1.6 : 0.9)));
    slide.columns.forEach((column, at) => {
      const x = M + at * (w + gap);
      shape({ x, y, w, h: cardH }, t.surface, "round");
      if (headed) one({ x: x + 0.4, y: y + 0.32, w: inner, h: 0.55 }, column.heading, t.accent, 20, 12, { bold: true, valign: "middle" });
      text({ x: x + 0.4, y: y + (headed ? 1.05 : 0.35), w: inner, h: bodyH }, column.bullets.map((item) => ({ text: item, size, color: t.ink, bullet: t.accent })), { gap: 12 });
    });
  } else if (slide.layout === "stats") {
    const gap = 0.4;
    const w = (CONTENT_W - gap * (slide.stats.length - 1)) / slide.stats.length;
    const cardH = Math.min(h, slide.stats.some((item) => item.label.length > 40) ? 3.8 : 3);
    const top = y + (h - cardH) / 2.6;
    const size = Math.min(...slide.stats.map((item) => fit([item.value || "0"], w - 0.5, 1.2, 54, 18, { bold: true })));
    const labelSize = Math.min(...slide.stats.map((item) => fit([item.label], w - 0.5, cardH - 2.1, 20, 9)));
    slide.stats.forEach((item, at) => {
      const x = M + at * (w + gap);
      shape({ x, y: top, w, h: cardH }, t.surface, "round");
      text({ x: x + 0.25, y: top + 0.45, w: w - 0.5, h: 1.2 }, [{ text: item.value, size, color: t.accent, bold: true }], { align: "center", valign: "middle" });
      text({ x: x + 0.25, y: top + 1.8, w: w - 0.5, h: cardH - 2.1 }, [{ text: item.label, size: labelSize, color: t.ink }], { align: "center" });
    });
  } else if (slide.layout === "steps") {
    const gap = 0.18;
    const rowH = Math.min(1.25, (h - gap * (slide.steps.length - 1)) / slide.steps.length);
    const dot = Math.min(0.6, rowH - 0.2);
    const labelW = 3.5;
    const x = M + 0.25 + dot + 0.3;
    const detailX = x + labelW + 0.3;
    const detailW = M + CONTENT_W - 0.3 - detailX;
    const labelSize = Math.min(...slide.steps.map((item) => fit([item.label], item.detail ? labelW : labelW + detailW, rowH - 0.15, 20, 10, { bold: true })));
    const detailSize = Math.min(...slide.steps.map((item) => fit([item.detail], detailW, rowH - 0.15, 17, 9)));
    slide.steps.forEach((item, at) => {
      const top = y + at * (rowH + gap);
      shape({ x: M, y: top, w: CONTENT_W, h: rowH }, t.surface, "round");
      shape({ x: M + 0.25, y: top + (rowH - dot) / 2, w: dot, h: dot }, t.accent, "circle");
      text({ x: M + 0.25, y: top + (rowH - dot) / 2, w: dot, h: dot }, [{ text: String(at + 1), size: 16, color: t.bg, bold: true }], { align: "center", valign: "middle" });
      text({ x, y: top + 0.05, w: item.detail ? labelW : labelW + detailW, h: rowH - 0.1 }, [{ text: item.label, size: labelSize, color: t.ink, bold: true }], { valign: "middle" });
      text({ x: detailX, y: top + 0.05, w: detailW, h: rowH - 0.1 }, [{ text: item.detail, size: detailSize, color: t.muted }], { valign: "middle" });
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
    if (chart) elements.push({ kind: "chart", chart, dark: themeId === "midnight", surface: t.surface, ink: t.ink, muted: t.muted, x: cardX + 0.3, y: y + 0.25, w: cardW - 0.6, h: h - 0.5 });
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
  text({ x: SLIDE_W - M - 0.8, y: 6.92, w: 0.8, h: 0.3 }, [{ text: String(index + 1), size: 11, color: t.muted }], { align: "center", valign: "middle" });
  return { background: t.bg, elements };
}
