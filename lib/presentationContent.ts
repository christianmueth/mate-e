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
  { id: "blank", label: "Blank" },
] as const;
export type SlideLayout = (typeof SLIDE_LAYOUTS)[number]["id"];

/** `credit` names where a picture came from (a photo's author and license, or "Illustration made with AI"). */
export type SlideImage = { url: string; width: number; height: number; alt: string; credit?: string };

/** Formatting the user gave a slide's own text (its title, or the rest of its text), over the look's. */
export type TextFormat = { font?: FontId; scale?: number; color?: string; bold?: boolean; italic?: boolean; underline?: boolean; align?: "left" | "center" | "right" };
export const OBJECT_SHAPES = [
  { id: "rect", label: "Rectangle" },
  { id: "round", label: "Rounded rectangle" },
  { id: "ellipse", label: "Oval" },
  { id: "triangle", label: "Triangle" },
  { id: "diamond", label: "Diamond" },
  { id: "arrow", label: "Arrow" },
  { id: "star", label: "Star" },
  { id: "line", label: "Line" },
] as const;
export type ObjectShape = (typeof OBJECT_SHAPES)[number]["id"];
/**
 * Something the user put on a slide themselves, over its layout, as in PowerPoint: a text box, a
 * shape (which can hold text) or a picture. Positions and sizes are in inches; `rotate` in degrees.
 * Colors are hex without "#"; an empty `fill` or `line` means none.
 */
export type SlideObject = {
  id: string;
  kind: "text" | "shape" | "image";
  x: number; y: number; w: number; h: number; rotate: number;
  shape?: ObjectShape;
  fill: string;
  line: string;
  lineWidth: number;
  text: string;
  font: FontId;
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: "left" | "center" | "right";
  valign: "top" | "middle" | "bottom";
  bullets: boolean;
  image?: SlideImage;
};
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
  /** What the user added or changed by hand, as in PowerPoint (all optional). */
  objects?: SlideObject[];
  format?: { title?: TextFormat; body?: TextFormat };
  background?: string;
  hidden?: boolean;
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
export const MOTIFS = ["circles", "grid", "equalizer", "brackets", "dots", "band", "rings", "stripes", "blocks", "arcs", "halftone", "waves", "none"] as const;
export type Motif = (typeof MOTIFS)[number];

/**
 * How slides are arranged: classic (title top left), centered, sidebar (a colored panel holds each
 * title), band (titles in a colored band across the top), magazine (numbered kickers, thin rules,
 * light title slides) or split (title slides half accent color).
 */
export const FRAMES = ["classic", "centered", "sidebar", "band", "magazine", "split"] as const;
export type Frame = (typeof FRAMES)[number];
/** Content slides on the light background, the dark one, or alternating. */
export const CANVASES = ["light", "dark", "alternate"] as const;
export type Canvas = (typeof CANVASES)[number];

/** A deck's look. Colors are hex without "#" (what PowerPoint takes). */
export type DeckStyle = {
  label: string;
  bg: string; surface: string; ink: string; muted: string; accent: string; accent2: string;
  dark: string; onDark: string; onDarkMuted: string;
  font: FontId; headingFont: FontId; motif: Motif; corners: "round" | "square"; upper: boolean;
  frame: Frame; canvas: Canvas;
  /** How illustrations for this deck should look (only for a designed style). */
  imageStyle?: string;
};

const PRESETS = {
  ocean: { label: "Ocean", bg: "FFFFFF", surface: "ECFDF9", ink: "0F2F31", muted: "4B6466", accent: "0D9488", accent2: "14B8A6", dark: "0B3B3A", onDark: "FFFFFF", onDarkMuted: "B5E4DD", font: "arial", headingFont: "arial", motif: "circles", corners: "round", upper: false, frame: "classic", canvas: "light" },
  indigo: { label: "Indigo", bg: "FFFFFF", surface: "EEF2FF", ink: "1E1B4B", muted: "4F5275", accent: "4F46E5", accent2: "818CF8", dark: "1E1B4B", onDark: "FFFFFF", onDarkMuted: "C7D2FE", font: "arial", headingFont: "trebuchet", motif: "rings", corners: "round", upper: false, frame: "sidebar", canvas: "light" },
  midnight: { label: "Midnight", bg: "0F172A", surface: "1E293B", ink: "F8FAFC", muted: "B6C2D3", accent: "22D3EE", accent2: "818CF8", dark: "020617", onDark: "FFFFFF", onDarkMuted: "A5C4D4", font: "arial", headingFont: "arial", motif: "dots", corners: "round", upper: false, frame: "centered", canvas: "light" },
  sand: { label: "Sand", bg: "FFFDF8", surface: "FBF1E1", ink: "3B2A1A", muted: "6F5B47", accent: "C2570C", accent2: "EA9A4B", dark: "4A2411", onDark: "FFFFFF", onDarkMuted: "F3D3B6", font: "arial", headingFont: "georgia", motif: "circles", corners: "round", upper: false, frame: "magazine", canvas: "light" },
  neon: { label: "Neon", bg: "07070F", surface: "14142A", ink: "EEF0FF", muted: "A9ADD6", accent: "1FF2D4", accent2: "FF3FD1", dark: "04040A", onDark: "FFFFFF", onDarkMuted: "8FF5E6", font: "arial", headingFont: "consolas", motif: "grid", corners: "square", upper: true, frame: "band", canvas: "light" },
  editorial: { label: "Editorial", bg: "FAF7F2", surface: "EFE8DC", ink: "1B1A17", muted: "5A554C", accent: "C8102E", accent2: "1B1A17", dark: "1B1A17", onDark: "FFFFFF", onDarkMuted: "E9DFD0", font: "georgia", headingFont: "georgia", motif: "band", corners: "square", upper: false, frame: "magazine", canvas: "light" },
  forest: { label: "Forest", bg: "F7FAF5", surface: "E5EFE0", ink: "1C2B1E", muted: "4A5D4C", accent: "2F7D32", accent2: "A3C76D", dark: "16301A", onDark: "FFFFFF", onDarkMuted: "C9E3B9", font: "trebuchet", headingFont: "trebuchet", motif: "rings", corners: "round", upper: false, frame: "centered", canvas: "alternate" },
  mono: { label: "Mono", bg: "FFFFFF", surface: "F1F1F1", ink: "111111", muted: "555555", accent: "111111", accent2: "888888", dark: "111111", onDark: "FFFFFF", onDarkMuted: "CCCCCC", font: "arial", headingFont: "arial", motif: "brackets", corners: "square", upper: true, frame: "split", canvas: "light" },
  sunset: { label: "Sunset", bg: "FFF7F2", surface: "FDE7DC", ink: "2A1530", muted: "6B4A5E", accent: "E4572E", accent2: "7B2CBF", dark: "2A1530", onDark: "FFFFFF", onDarkMuted: "FFC9B0", font: "trebuchet", headingFont: "trebuchet", motif: "waves", corners: "round", upper: false, frame: "centered", canvas: "light" },
  blueprint: { label: "Blueprint", bg: "0E2A47", surface: "163A5F", ink: "EAF3FF", muted: "A9C4E0", accent: "5BC0EB", accent2: "FDE74C", dark: "081B30", onDark: "FFFFFF", onDarkMuted: "A9D8F0", font: "verdana", headingFont: "consolas", motif: "grid", corners: "square", upper: true, frame: "sidebar", canvas: "light" },
  citrus: { label: "Citrus", bg: "FFFDF0", surface: "FFF3B8", ink: "1F2A12", muted: "55603F", accent: "3A7D1E", accent2: "F2B705", dark: "1F2A12", onDark: "FFFFFF", onDarkMuted: "F7E27A", font: "verdana", headingFont: "impact", motif: "blocks", corners: "square", upper: true, frame: "split", canvas: "alternate" },
  noir: { label: "Noir", bg: "0D0D0D", surface: "1C1C1C", ink: "F5F5F5", muted: "B3B3B3", accent: "E63946", accent2: "F1FAEE", dark: "000000", onDark: "FFFFFF", onDarkMuted: "D9D9D9", font: "georgia", headingFont: "georgia", motif: "stripes", corners: "square", upper: false, frame: "magazine", canvas: "light" },
  aurora: { label: "Aurora", bg: "FFFFFF", surface: "EEF0FB", ink: "0B1026", muted: "4A4F6E", accent: "5B3FD9", accent2: "2EE6A8", dark: "0B1026", onDark: "FFFFFF", onDarkMuted: "B9F5DF", font: "trebuchet", headingFont: "trebuchet", motif: "waves", corners: "round", upper: false, frame: "centered", canvas: "dark" },
  terracotta: { label: "Terracotta", bg: "FBF4EC", surface: "F3E1CF", ink: "3A2318", muted: "6E5446", accent: "B5482A", accent2: "D99A3E", dark: "3A2318", onDark: "FFFFFF", onDarkMuted: "F2C9A8", font: "trebuchet", headingFont: "georgia", motif: "arcs", corners: "round", upper: false, frame: "split", canvas: "light" },
  lagoon: { label: "Lagoon", bg: "F2FBFC", surface: "D9F1F6", ink: "03244A", muted: "3E5D73", accent: "0077B6", accent2: "00B4D8", dark: "03045E", onDark: "FFFFFF", onDarkMuted: "90E0EF", font: "verdana", headingFont: "verdana", motif: "waves", corners: "round", upper: false, frame: "band", canvas: "alternate" },
  royal: { label: "Royal", bg: "FFFFFF", surface: "F3EEFB", ink: "1D1033", muted: "554869", accent: "6A2C91", accent2: "D4A017", dark: "1D1033", onDark: "FFFFFF", onDarkMuted: "E8D9A8", font: "palatino", headingFont: "palatino", motif: "rings", corners: "square", upper: true, frame: "classic", canvas: "light" },
  bauhaus: { label: "Bauhaus", bg: "F4F1EA", surface: "E6E1D6", ink: "111111", muted: "4D4A44", accent: "D62828", accent2: "F7B801", dark: "1D3557", onDark: "FFFFFF", onDarkMuted: "F7D774", font: "arial", headingFont: "trebuchet", motif: "blocks", corners: "square", upper: true, frame: "split", canvas: "light" },
  cyber: { label: "Cyber", bg: "0A0A0A", surface: "1A1A1A", ink: "F2F2F2", muted: "B0B0B0", accent: "F9F002", accent2: "00F0FF", dark: "000000", onDark: "FFFFFF", onDarkMuted: "C9F7FA", font: "consolas", headingFont: "impact", motif: "halftone", corners: "square", upper: true, frame: "band", canvas: "dark" },
  rose: { label: "Rose", bg: "FFF8F9", surface: "FCE4EA", ink: "3D1220", muted: "6E4552", accent: "C2185B", accent2: "F48FB1", dark: "3D1220", onDark: "FFFFFF", onDarkMuted: "F8C6D6", font: "georgia", headingFont: "palatino", motif: "arcs", corners: "round", upper: false, frame: "centered", canvas: "light" },
  slate: { label: "Slate", bg: "F8FAFC", surface: "E2E8F0", ink: "0F172A", muted: "475569", accent: "2563EB", accent2: "94A3B8", dark: "0F172A", onDark: "FFFFFF", onDarkMuted: "BFD0EA", font: "arial", headingFont: "arial", motif: "stripes", corners: "square", upper: false, frame: "sidebar", canvas: "alternate" },
  matcha: { label: "Matcha", bg: "F6F8EF", surface: "E4EBD3", ink: "233018", muted: "56614A", accent: "5B7F2A", accent2: "C9B37E", dark: "2B3A1F", onDark: "FFFFFF", onDarkMuted: "DCE8C0", font: "trebuchet", headingFont: "palatino", motif: "dots", corners: "round", upper: false, frame: "centered", canvas: "light" },
  ember: { label: "Ember", bg: "140B07", surface: "26160F", ink: "FBEFE6", muted: "CDB3A3", accent: "FF6B1A", accent2: "FFC145", dark: "0A0503", onDark: "FFFFFF", onDarkMuted: "FFD3A8", font: "arial", headingFont: "impact", motif: "arcs", corners: "square", upper: true, frame: "split", canvas: "dark" },
  arctic: { label: "Arctic", bg: "FFFFFF", surface: "EAF4FB", ink: "0B2545", muted: "47607A", accent: "1B78C0", accent2: "13315C", dark: "0B2545", onDark: "FFFFFF", onDarkMuted: "A8D4F2", font: "verdana", headingFont: "verdana", motif: "halftone", corners: "round", upper: false, frame: "magazine", canvas: "light" },
  vintage: { label: "Vintage", bg: "F5EBDD", surface: "EADBC4", ink: "3B2F2F", muted: "6A5A52", accent: "8C2F39", accent2: "2E5E4E", dark: "2E2622", onDark: "FFFFFF", onDarkMuted: "E6D3B3", font: "georgia", headingFont: "courier", motif: "stripes", corners: "square", upper: true, frame: "classic", canvas: "light" },
  candy: { label: "Candy", bg: "FFFFFF", surface: "FFF0F6", ink: "2B2D42", muted: "5C5E73", accent: "E0336E", accent2: "3A86FF", dark: "3A0CA3", onDark: "FFFFFF", onDarkMuted: "FFC2D6", font: "trebuchet", headingFont: "trebuchet", motif: "dots", corners: "round", upper: false, frame: "band", canvas: "light" },
  graphite: { label: "Graphite", bg: "1E1E24", surface: "2A2A33", ink: "F1F1F1", muted: "B4B4BE", accent: "FFB400", accent2: "9BA3AF", dark: "121216", onDark: "FFFFFF", onDarkMuted: "FFE29A", font: "arial", headingFont: "arial", motif: "brackets", corners: "square", upper: true, frame: "sidebar", canvas: "dark" },
  solar: { label: "Solar", bg: "FFFBEA", surface: "FFF1B8", ink: "2D2300", muted: "605530", accent: "B45309", accent2: "1D4ED8", dark: "1E3A8A", onDark: "FFFFFF", onDarkMuted: "FDE68A", font: "trebuchet", headingFont: "georgia", motif: "rings", corners: "round", upper: false, frame: "band", canvas: "alternate" },
  lavender: { label: "Lavender", bg: "FAF8FF", surface: "EDE7FB", ink: "2A1F45", muted: "5D5375", accent: "7C3AED", accent2: "F472B6", dark: "2A1F45", onDark: "FFFFFF", onDarkMuted: "E2D4FF", font: "trebuchet", headingFont: "trebuchet", motif: "waves", corners: "round", upper: false, frame: "centered", canvas: "alternate" },
  espresso: { label: "Espresso", bg: "F7F1EA", surface: "EBDDCD", ink: "2B1B12", muted: "65513F", accent: "7B4B2A", accent2: "C08552", dark: "2B1B12", onDark: "FFFFFF", onDarkMuted: "E9CBA7", font: "palatino", headingFont: "palatino", motif: "circles", corners: "round", upper: false, frame: "magazine", canvas: "light" },
  signal: { label: "Signal", bg: "FFFFFF", surface: "F2F2F2", ink: "000000", muted: "4D4D4D", accent: "E84300", accent2: "000000", dark: "000000", onDark: "FFFFFF", onDarkMuted: "FFB38F", font: "arial", headingFont: "impact", motif: "stripes", corners: "square", upper: true, frame: "band", canvas: "light" },
  jungle: { label: "Jungle", bg: "0F1F17", surface: "18302A", ink: "EAF7EF", muted: "A9C7B6", accent: "3DDC84", accent2: "F4D35E", dark: "07130D", onDark: "FFFFFF", onDarkMuted: "B6F0CF", font: "verdana", headingFont: "trebuchet", motif: "blocks", corners: "round", upper: false, frame: "sidebar", canvas: "dark" },
  reef: { label: "Reef", bg: "F0FBF9", surface: "D8F3EE", ink: "0E3B43", muted: "3F646A", accent: "D9423F", accent2: "247BA0", dark: "0E3B43", onDark: "FFFFFF", onDarkMuted: "B5E8DF", font: "trebuchet", headingFont: "trebuchet", motif: "circles", corners: "round", upper: false, frame: "split", canvas: "alternate" },
} as const satisfies Record<string, DeckStyle>;
export type ThemeId = keyof typeof PRESETS;

/**
 * A new look: one of the palettes, with a random arrangement, pattern, canvas and type. There are
 * thousands of combinations, so "Remix" keeps offering looks nobody has seen.
 */
export function remixLook(random: () => number = Math.random): DeckStyle {
  const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length) % items.length];
  const palette = pick(Object.values(PRESETS) as DeckStyle[]);
  const pairs: Array<[FontId, FontId]> = [["arial", "impact"], ["arial", "georgia"], ["trebuchet", "trebuchet"], ["verdana", "consolas"], ["georgia", "georgia"], ["palatino", "palatino"], ["arial", "trebuchet"], ["consolas", "consolas"], ["trebuchet", "palatino"], ["georgia", "courier"]];
  const [font, headingFont] = pick(pairs);
  const motif = pick(MOTIFS.filter((item) => item !== "none"));
  return normalizeStyle({
    ...palette,
    label: `${palette.label} ${motif[0].toUpperCase()}${motif.slice(1)}`,
    font, headingFont, motif,
    frame: pick(FRAMES), canvas: pick(CANVASES),
    corners: random() < 0.5 ? "round" : "square",
    upper: headingFont === "impact" || (headingFont !== "georgia" && headingFont !== "palatino" && random() < 0.35),
  }) ?? THEMES.ocean;
}

/** A ready-made look that suits the subject, for a deck without a designed one. */
export function presetFor(text: string): ThemeId {
  const subject = text.slice(0, 4_000).toLowerCase();
  const rules: Array<[RegExp, ThemeId]> = [
    [/\b(techno|rave|club|dj|nightlife|edm|festival|music|band|concert)\b/, "neon"],
    [/\b(game|gaming|esports|crypto|web3|blockchain|cyber)\b/, "cyber"],
    [/\b(ai|software|saas|platform|api|cloud|data|engineering|robot|hardware|developer)\b/, "blueprint"],
    [/\b(bank|finance|invest|fund|legal|law|consult|audit|insurance)\b/, "editorial"],
    [/\b(food|restaurant|cafe|coffee|bakery|recipe|wine|travel|hotel|hospitality)\b/, "terracotta"],
    [/\b(wellness|health|yoga|nature|garden|farm|climate|sustainab|eco)\b/, "matcha"],
    [/\b(school|kids|children|education|teach|classroom|community|nonprofit)\b/, "candy"],
    [/\b(fashion|luxury|art|gallery|architecture|design|beauty)\b/, "noir"],
    [/\b(ocean|marine|sea|beach|water|boat|surf)\b/, "lagoon"],
    [/\b(startup|pitch|seed|series a|investor|fundrais)\b/, "signal"],
  ];
  return rules.find(([pattern]) => pattern.test(subject))?.[1] ?? "slate";
}

/** `theme` "custom" uses `style`, a look designed for this deck; `style` is kept when a preset is picked, so it can come back. */
/** `designed` keeps the look made for the deck when a remix replaces `style`; `made` says what went into it (research, pictures). */
export type Presentation = { version: 1; theme: ThemeId | "custom"; style?: DeckStyle; designed?: DeckStyle; made?: string[]; slides: Slide[] };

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
    frame: FRAMES.includes(raw.frame as Frame) ? (raw.frame as Frame) : FRAMES.includes(raw.layout as Frame) ? (raw.layout as Frame) : "classic",
    canvas: CANVASES.includes(raw.canvas as Canvas) ? (raw.canvas as Canvas) : "light",
    ...(line(raw.imageStyle, 300) ? { imageStyle: line(raw.imageStyle, 300) } : {}),
  };
}

export const MAX_SLIDES = 40;

/** A picture the app serves itself (kept in its database): /api/slide-pictures/:id on its own site. */
export function isOwnServedImageUrl(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname;
    const ownHost = host === "mate-e.com" || host === "www.mate-e.com" || host.endsWith(".vercel.app") || ((host === "localhost" || host === "127.0.0.1") && url.protocol === "http:");
    return ownHost && (url.protocol === "https:" || url.protocol === "http:") && /^\/api\/slide-pictures\/[a-z0-9]{20,40}$/.test(url.pathname) && !url.search;
  } catch {
    return false;
  }
}

/** Only images in our own public Blob store or served by the app itself, so the server never fetches arbitrary URLs. */
export function isOwnBlobImageUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.hostname.endsWith(".public.blob.vercel-storage.com") && url.pathname.startsWith("/uploads/images/")) return true;
  } catch {
    return false;
  }
  return isOwnServedImageUrl(value);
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
/** The ready-made looks, made readable the same way as a designed one. */
export const THEMES = Object.fromEntries(Object.entries(PRESETS).map(([id, look]) => [id, normalizeStyle(look) ?? look])) as Record<ThemeId, DeckStyle>;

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

const MAX_OBJECTS = 40;
const fontId = (value: unknown): FontId | undefined => (typeof value === "string" && Object.prototype.hasOwnProperty.call(FONTS, value) ? (value as FontId) : undefined);
const between = (value: unknown, min: number, max: number, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);
const round2 = (value: number) => Math.round(value * 100) / 100;

/** Formatting for a slide's own text, or undefined when there is none. */
function readTextFormat(value: unknown): TextFormat | undefined {
  const raw = record(value);
  const format: TextFormat = {};
  const font = fontId(raw.font);
  if (font) format.font = font;
  if (typeof raw.scale === "number" && Number.isFinite(raw.scale) && raw.scale !== 1) format.scale = round2(between(raw.scale, 0.5, 2, 1));
  const color = hex(raw.color);
  if (color) format.color = color;
  for (const key of ["bold", "italic", "underline"] as const) if (typeof raw[key] === "boolean") format[key] = raw[key] as boolean;
  if (raw.align === "left" || raw.align === "center" || raw.align === "right") format.align = raw.align;
  return Object.keys(format).length ? format : undefined;
}

/** A text box, shape or picture the user put on a slide, cleaned; null when it can't be shown. */
export function readObject(value: unknown, at = 0): SlideObject | null {
  const raw = record(value);
  const kind = raw.kind === "text" || raw.kind === "shape" || raw.kind === "image" ? raw.kind : null;
  if (!kind) return null;
  const image = kind === "image" ? readImage(raw.image, []) : null;
  if (kind === "image" && !image) return null;
  const shape = OBJECT_SHAPES.some((item) => item.id === raw.shape) ? (raw.shape as ObjectShape) : "rect";
  const w = round2(between(raw.w, shape === "line" ? 0.05 : 0.1, SLIDE_W * 2, 3));
  const h = round2(between(raw.h, kind === "shape" && shape === "line" ? 0 : 0.1, SLIDE_H * 2, 1));
  const text = kind === "image" ? "" : typeof raw.text === "string" ? raw.text.split(/\r?\n/).map((item) => line(item, 500)).join("\n").slice(0, 2000) : "";
  const id = typeof raw.id === "string" && /^[\w-]{1,40}$/.test(raw.id) ? raw.id : `o${at}${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    kind,
    x: round2(between(raw.x, -SLIDE_W, SLIDE_W * 2, 1)),
    y: round2(between(raw.y, -SLIDE_H, SLIDE_H * 2, 1)),
    w,
    h,
    rotate: Math.round(((between(raw.rotate, -3600, 3600, 0) % 360) + 360) % 360),
    ...(kind === "shape" ? { shape } : {}),
    fill: typeof raw.fill === "string" && raw.fill === "" ? "" : hex(raw.fill) ?? (kind === "shape" ? "4472C4" : ""),
    line: typeof raw.line === "string" && raw.line === "" ? "" : hex(raw.line) ?? (kind === "shape" && shape === "line" ? "4472C4" : ""),
    lineWidth: round2(between(raw.lineWidth, 0, 20, kind === "shape" && shape === "line" ? 2 : 1)),
    text,
    font: fontId(raw.font) ?? "arial",
    size: Math.round(between(raw.size, 6, 200, 18)),
    color: hex(raw.color) ?? (kind === "shape" ? "FFFFFF" : "1F2937"),
    bold: raw.bold === true,
    italic: raw.italic === true,
    underline: raw.underline === true,
    align: raw.align === "center" || raw.align === "right" ? raw.align : kind === "shape" ? "center" : "left",
    valign: raw.valign === "middle" || raw.valign === "bottom" || raw.valign === "top" ? raw.valign : kind === "shape" ? "middle" : "top",
    bullets: raw.bullets === true,
    ...(image ? { image } : {}),
  };
}

/** `keepEmpty`: the user's own deck, where an empty slide or field is one they are still filling in. */
function normalizeSlide(value: unknown, images: SlideImage[], keepEmpty = false): Slide | null {
  const raw = record(value);
  const keep = <T,>(items: T[], filled: (item: T) => boolean) => (keepEmpty ? items : items.filter(filled));
  const slide: Slide = {
    layout: SLIDE_LAYOUTS.some((item) => item.id === raw.layout) ? (raw.layout as SlideLayout) : "bullets",
    title: line(raw.title ?? raw.heading, 160),
    subtitle: line(raw.subtitle, 300),
    bullets: readBullets(raw),
    columns: keep(list(raw.columns).slice(0, 2).map((item) => ({ heading: line(record(item).heading, 80), bullets: bulletList(record(item).bullets, 6) })), (item) => Boolean(item.heading || item.bullets.length)),
    stats: keep(list(raw.stats).slice(0, 4).map((item) => ({ value: line(record(item).value, 24), label: line(record(item).label, 120) })), (item) => Boolean(item.value || item.label)),
    // "cards" keep their {heading, text} in the same place as steps.
    steps: keep((list(raw.steps).length ? list(raw.steps) : list(raw.cards)).slice(0, 5).map((item) => ({ label: line(record(item).label ?? record(item).heading, 80), detail: line(record(item).detail ?? record(item).text, 240) })), (item) => Boolean(item.label || item.detail)),
    quote: line(raw.quote, 400),
    attribution: line(raw.attribution, 120),
    image: readImage(raw.image, images),
    chart: normalizeChart(raw.chart),
    notes: paragraphs(raw.notes, 3000),
  };
  const objects = list(raw.objects).slice(0, MAX_OBJECTS).map((item, at) => readObject(item, at)).filter((item): item is SlideObject => Boolean(item));
  if (objects.length) slide.objects = objects;
  const format = { title: readTextFormat(record(raw.format).title), body: readTextFormat(record(raw.format).body) };
  if (format.title || format.body) slide.format = Object.fromEntries(Object.entries(format).filter(([, item]) => item));
  const background = hex(raw.background);
  if (background) slide.background = background;
  if (raw.hidden === true) slide.hidden = true;
  // A layout with nothing to fill it would be a blank slide: show what there is as bullets. (A
  // picture slide needs its picture; the user's other empty layouts are theirs to fill.)
  const empty = { two_column: !slide.columns.length, stats: !slide.stats.length, steps: !slide.steps.length, cards: !slide.steps.length, quote: !slide.quote, image: !slide.image, chart: !slide.chart } as Partial<Record<SlideLayout, boolean>>;
  if (empty[slide.layout] && (!keepEmpty || slide.layout === "image")) slide.layout = "bullets";
  // A bullet slide can't show a picture: make it a picture slide, so the picture isn't lost.
  if (slide.layout === "bullets" && slide.image) slide.layout = "image";
  const hasContent = slide.title || slide.subtitle || slide.bullets.length || slide.columns.length || slide.stats.length || slide.steps.length || slide.quote || slide.image || slide.chart || objects.length;
  return hasContent || keepEmpty ? slide : null;
}

/**
 * A clean presentation from saved, edited or model-written data, or null when there are no slides.
 * `keepEmpty`: a deck as the user keeps it (empty slides and fields stay); a model's are tidied.
 */
export function normalizePresentation(value: unknown, images: SlideImage[] = [], options: { keepEmpty?: boolean } = {}): Presentation | null {
  const raw = record(value);
  const slides = list(raw.slides).slice(0, MAX_SLIDES).map((item) => normalizeSlide(item, images, options.keepEmpty)).filter((item): item is Slide => Boolean(item));
  if (!slides.length) return null;
  const style = normalizeStyle(raw.style);
  const preset = typeof raw.theme === "string" && Object.prototype.hasOwnProperty.call(THEMES, raw.theme) ? (raw.theme as ThemeId) : null;
  const theme = preset ?? (style && (raw.theme === "custom" || raw.theme === undefined) ? "custom" : "ocean");
  const designed = normalizeStyle(raw.designed);
  const made = list(raw.made).map((item) => line(item, 200)).filter(Boolean).slice(0, 6);
  return { version: 1, theme, ...(style ? { style } : {}), ...(designed ? { designed } : {}), ...(made.length ? { made } : {}), slides };
}

/** A saved deck (or one the page holds): empty slides and fields the user is still filling in stay. */
export function parsePresentation(json: string): Presentation | null {
  try {
    return normalizePresentation(JSON.parse(json), [], { keepEmpty: true });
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
    .map((slide, index) => [`Slide ${index + 1}: ${slide.title || "Untitled"}`, ...slideLines(slide).map((item) => `- ${item}`), ...(slide.objects ?? []).flatMap((item) => (item.text.trim() ? item.text.split("\n").filter((text) => text.trim()).map((text) => `- ${text.trim()}`) : [])), slide.notes ? `Notes: ${slide.notes}` : ""].filter(Boolean).join("\n"))
    .join("\n\n");
}

/** What the user did by hand on a slide (their boxes, shapes, pictures, formatting, background, hidden). */
export function handEdits(slide: Slide): Pick<Slide, "objects" | "format" | "background" | "hidden"> {
  return { ...(slide.objects?.length ? { objects: slide.objects } : {}), ...(slide.format ? { format: slide.format } : {}), ...(slide.background ? { background: slide.background } : {}), ...(slide.hidden ? { hidden: true } : {}) };
}
/** A slide without what the user did by hand: what a model gets to rewrite. */
export function withoutHandEdits(slide: Slide): Slide {
  const rest = { ...slide };
  delete rest.objects;
  delete rest.format;
  delete rest.background;
  delete rest.hidden;
  return rest;
}
/**
 * After a model rewrote a deck: each slide gets back what the user did by hand on it, matched by
 * its title (or by its place, when the slides are the same in number).
 */
export function carryHandEdits(before: Presentation, after: Presentation) {
  const used = new Set<number>();
  const key = (slide: Slide) => slide.title.trim().toLowerCase();
  after.slides = after.slides.map((slide, at) => {
    let from = before.slides.findIndex((item, index) => !used.has(index) && key(item) && key(item) === key(slide));
    if (from < 0 && before.slides.length === after.slides.length && !used.has(at)) from = at;
    if (from < 0) return slide;
    used.add(from);
    return { ...slide, ...handEdits(before.slides[from]) };
  });
  return after;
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

/**
 * A slide with one field changed, as typed on the slide: `field` is a text box's `edit.field`;
 * `value` is its text (lists: one line per item; empty lines dropped). Unknown fields change nothing.
 */
export function applyTextEdit(slide: Slide, field: string, value: string): Slide {
  const single = value.replace(/\s+/g, " ").trim();
  const items = value.split(/\r?\n/).map((item) => item.replace(/\s+/g, " ").trim()).filter(Boolean);
  const [name, at, part] = field.split(".");
  const index = Number(at);
  switch (name) {
    case "title":
      return { ...slide, title: single.slice(0, 160) };
    case "subtitle":
      // A title slide without a subtitle shows its bullets in that line: typing there replaces them.
      return { ...slide, subtitle: single.slice(0, 300), ...(!slide.subtitle && ["title", "section"].includes(slide.layout) ? { bullets: [] } : {}) };
    case "bullets":
      return { ...slide, bullets: items.slice(0, 12).map((item) => item.slice(0, 300)) };
    case "quote":
      return { ...slide, quote: single.slice(0, 400) };
    case "attribution":
      return { ...slide, attribution: single.slice(0, 120) };
    case "columns":
      if (!slide.columns[index]) return slide;
      return { ...slide, columns: slide.columns.map((column, i) => (i !== index ? column : part === "heading" ? { ...column, heading: single.slice(0, 80) } : { ...column, bullets: items.slice(0, 10) })) };
    case "stats":
      if (!slide.stats[index]) return slide;
      return { ...slide, stats: slide.stats.map((item, i) => (i !== index ? item : part === "value" ? { ...item, value: single.slice(0, 24) } : { ...item, label: single.slice(0, 160) })) };
    case "steps":
      if (!slide.steps[index]) return slide;
      return { ...slide, steps: slide.steps.map((item, i) => (i !== index ? item : part === "label" ? { ...item, label: single.slice(0, 120) } : { ...item, detail: single.slice(0, 300) })) };
    default:
      return slide;
  }
}

export const SLIDE_W = 13.333;
export const SLIDE_H = 7.5;

type Box = { x: number; y: number; w: number; h: number };
/** A slide field shown by a text box: "title", "subtitle", "bullets", "quote", "attribution", "columns.0.heading", "columns.0.bullets", "stats.1.value", "steps.2.detail"… */
export type TextEdit = { field: string; raw: string | string[]; upper?: boolean };
export type Para = { text: string; size: number; color: string; font: FontId; bold?: boolean; italic?: boolean; underline?: boolean; bullet?: string };
export type SlideElement =
  /** `opacity` (0 to 1) lets a picture show through, as on a full-slide photo. */
  | (Box & { kind: "shape"; fill: string; shape: "rect" | "round" | "circle"; opacity?: number })
  /** `edit` names the slide field the text shows (as typed, before capitals), so it can be edited on the slide. */
  /** `prompt`: an empty field shown as "Click to add..." while the deck is edited (never shown or saved otherwise). */
  | (Box & { kind: "text"; paras: Para[]; align: "left" | "center" | "right"; valign: "top" | "middle"; gap: number; edit?: TextEdit; prompt?: boolean })
  /** "cover" fills the box and crops the picture's edges; "contain" (the box already has its shape) shows all of it. */
  | (Box & { kind: "image"; src: string; alt: string; fit: "contain" | "cover"; /** The picture's own height / width. */ aspect: number })
  | (Box & { kind: "chart"; chart: ChartSpec; dark: boolean; surface: string; ink: string; muted: string });

const M = 0.8;
const CONTENT_W = SLIDE_W - M * 2;

/** At most this little of a found photo may be cut off when it fills a panel: about a fifth of its width or height. */
export const MIN_SHOWN = 0.78;
/** A photo filling the whole slide (behind a title) may lose a little more. */
const MIN_SHOWN_FULL = 0.72;

/**
 * Found photos and AI illustrations may lose a little at the edges. The user's own pictures never,
 * nor a website's preview picture ("Image: site"): those are often screenshots or cards with words.
 */
export function canCrop(image: SlideImage) {
  return /^(Photo|Illustration)\b/.test(image.credit ?? "");
}

/** Only a found photo goes behind the slide's words: anything else may have words of its own that would clash. */
export function canGoBehindText(image: SlideImage) {
  return /^Photo\b/.test(image.credit ?? "");
}

/** How much of a picture stays in view when it fills a box of this shape, along the side that gets cut (1 = all of it). */
export function shownWhenFilling(image: SlideImage, box: { w: number; h: number }) {
  const picture = image.height / image.width;
  const frame = box.h / box.w;
  return picture > frame ? frame / picture : picture / frame;
}

/**
 * Slides with room for a picture: openings, sections, the closing, quotes, short points and small
 * sets of figures. Charts, two columns, crowded cards or steps and Sources need the whole slide.
 */
export function pictureFits(slide: Slide) {
  if (/^(sources?|references?)\b/i.test(slide.title.trim())) return false;
  // A slide the user arranged by hand (blank, or with their own boxes, shapes or pictures) is theirs.
  if (slide.objects?.length) return false;
  switch (slide.layout) {
    case "blank":
    case "chart":
    case "two_column":
      return false;
    case "stats":
    case "cards":
      // Up to three (beside a picture they stack as rows); four need the whole width.
      return (slide.layout === "stats" ? slide.stats.length : slide.steps.length) <= 3;
    case "steps":
      return slide.steps.length <= 4;
    case "bullets":
    case "image":
      return slide.bullets.length <= 5;
    default:
      return true;
  }
}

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

const PROMPTS: Record<string, string> = { title: "Click to add title", subtitle: "Click to add subtitle", bullets: "Click to add text", quote: "Click to add a quote", attribution: "Who said it", heading: "Heading", value: "Number", label: "What it means", detail: "Click to add text" };
function promptFor(field: string) {
  const [name, , part] = field.split(".");
  return PROMPTS[part ?? name] ?? PROMPTS[name] ?? "Click to add text";
}

/**
 * Everything on a slide, as drawn on the page and in the PowerPoint file: the layout (`elements`,
 * with the user's formatting of its text), the background, and the user's own text boxes, shapes
 * and pictures over it (`objects`). `prompts`: while editing, empty fields show "Click to add...".
 */
export function slideElements(slide: Slide, theme: ThemeId | DeckStyle, index: number, options: { prompts?: boolean } = {}): { background: string; elements: SlideElement[]; objects: SlideObject[] } {
  const drawn = layoutElements(slide, theme, index, Boolean(options.prompts));
  const format = slide.format;
  const elements = format?.title || format?.body
    ? drawn.elements.map((element) => {
      if (element.kind !== "text" || !element.edit) return element;
      const style = element.edit.field === "title" ? format.title : format.body;
      if (!style) return element;
      return {
        ...element,
        align: style.align ?? element.align,
        paras: element.paras.map((para) => ({
          ...para,
          size: Math.round(para.size * (style.scale ?? 1) * 10) / 10,
          color: style.color ?? para.color,
          font: style.font ?? para.font,
          bold: style.bold ?? para.bold,
          italic: style.italic ?? para.italic,
          underline: style.underline ?? para.underline,
        })),
      };
    })
    : drawn.elements;
  return { background: slide.background ?? drawn.background, elements, objects: slide.objects ?? [] };
}

function layoutElements(slide: Slide, theme: ThemeId | DeckStyle, index: number, prompts: boolean): { background: string; elements: SlideElement[] } {
  const base: DeckStyle = typeof theme === "string" ? (THEMES[theme] ?? THEMES.ocean) : theme;
  const opening = slide.layout === "title" || slide.layout === "section" || slide.layout === "closing";
  // A dark canvas (all content slides, or every other one) draws them in the dark colors.
  const darkSlide = !opening && (base.canvas === "dark" || (base.canvas === "alternate" && index % 2 === 1));
  const t: DeckStyle = darkSlide ? darkCanvas(base) : base;
  const frame: Frame = t.frame ?? "classic";
  const head = FONTS[t.headingFont];
  const body = FONTS[t.font];
  const headFactor = (t.headingFont === "impact" ? head.w : head.wb) * (t.upper ? 1.16 : 1);
  const elements: SlideElement[] = [];
  const round = t.corners === "square" ? "rect" : "round";
  const shape = (box: Box, fill: string, kind: "rect" | "round" | "circle" = "rect", opacity?: number) =>
    elements.push({ kind: "shape", ...box, fill, shape: kind === "round" ? round : kind, ...(opacity !== undefined ? { opacity } : {}) });
  const text = (box: Box, paras: Para[], options: { align?: "left" | "center"; valign?: "top" | "middle"; gap?: number; edit?: TextEdit } = {}) => {
    const filled = paras.filter((para) => para.text);
    if (filled.length) elements.push({ kind: "text", ...box, paras: filled, align: options.align ?? "left", valign: options.valign ?? "top", gap: options.gap ?? 0, ...(options.edit ? { edit: options.edit } : {}) });
    // An empty field, while the deck is edited: a prompt to click into, in the field's own style.
    else if (prompts && options.edit) {
      const like = paras[0] ?? { size: 24, color: t.muted, font: t.font };
      const size = Math.min(like.size, options.edit.field === "title" ? 40 : 24);
      elements.push({ kind: "text", ...box, paras: [{ ...like, text: promptFor(options.edit.field), size }], align: options.align ?? "left", valign: options.valign ?? "top", gap: 0, edit: { ...options.edit, raw: Array.isArray(options.edit.raw) ? [] : "" }, prompt: true });
    }
  };
  /** The edit for a field that holds one line of text. */
  const field = (name: string, raw: string, upper = false): TextEdit => ({ field: name, raw, ...(upper ? { upper } : {}) });
  /** One paragraph sized to its box; `heading` uses the heading font (and capitals, when the style has them). */
  const one = (box: Box, value: string, color: string, max: number, min: number, options: { heading?: boolean; bold?: boolean; italic?: boolean; align?: "left" | "center"; valign?: "top" | "middle"; edit?: string } = {}) => {
    const shown = options.heading && t.upper ? value.toUpperCase() : value;
    const bold = options.heading ? t.headingFont !== "impact" : options.bold;
    const factor = options.heading ? headFactor : bold ? body.wb : body.w;
    const edit = options.edit ? field(options.edit, value, Boolean(options.heading && t.upper)) : undefined;
    text(box, [{ text: shown, size: fit([shown], box.w, box.h, max, min, { factor }), color, font: options.heading ? t.headingFont : t.font, bold, italic: options.italic }], { ...options, edit });
  };
  const bullets = (box: Box, items: string[], color: string, max: number, min = 11, bullet = t.accent, edit = "bullets") => {
    const gap = items.length > 5 ? 7 : items.length > 3 ? 14 : 20;
    const size = fit(items, box.w, box.h, max, min, { factor: body.w, gap, bullet: true });
    text(box, items.map((item) => ({ text: item, size, color, font: t.font, bullet })), { gap, edit: { field: edit, raw: items } });
  };
  const pageNumber = (color: string, x = SLIDE_W - M - 0.8) => text({ x, y: 6.92, w: 0.8, h: 0.3 }, [{ text: String(index + 1), size: 11, color, font: t.font }], { align: "center", valign: "middle" });
  const picture = (image: SlideImage, box: Box) => elements.push({ kind: "image", src: image.url, alt: image.alt, fit: "cover", aspect: image.height / image.width, ...box });
  /** A picture's credit, on a shaded strip along the bottom of where it sits. */
  const creditOver = (image: SlideImage, box: Box) => {
    if (!image.credit) return;
    shape({ x: box.x, y: box.y + box.h - 0.42, w: box.w, h: 0.42 }, "000000", "rect", 0.45);
    one({ x: box.x + 0.15, y: box.y + box.h - 0.38, w: box.w - 0.3, h: 0.34 }, image.credit, "FFFFFF", 9, 7, { valign: "middle" });
  };
  /** The largest box with the picture's own shape inside `area`, centred: the whole picture, nothing cut off. */
  const within = (image: SlideImage, area: Box): Box => {
    const scale = Math.min(area.w / image.width, area.h / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
  };
  /**
   * A picture in a panel: it fills the panel when little of it is lost (found photos and AI
   * illustrations only), otherwise it sits whole inside `inset`. The user's own pictures
   * (screenshots, diagrams, photos of documents) are never cut. Returns where it went.
   */
  const place = (image: SlideImage, panel: Box, inset: Box, least = MIN_SHOWN) => {
    const box = canCrop(image) && shownWhenFilling(image, panel) >= least ? panel : within(image, inset);
    picture(image, box);
    return box;
  };
  /** A panel as tall as the slide, as wide as the picture's shape needs (within limits). */
  const panelWidth = (image: SlideImage, min: number, max: number) => Math.min(max, Math.max(min, SLIDE_H / (image.height / image.width)));

  // A blank slide: only its background (and whatever the user puts on it).
  if (slide.layout === "blank") return { background: darkSlide ? t.bg : t.surface, elements };

  // Title, section and closing slides, arranged by the style's frame.
  if (opening) {
    const glow = onDarkAccent(t);
    const withList = slide.layout === "closing" && slide.bullets.length > 0;
    const big = slide.layout === "title" ? 48 : 42;
    const subtitle = slide.subtitle || (withList ? "" : slide.bullets.join(" · "));
    const listOrSubtitle = (x: number, y: number, w: number, color: string, muted: string, bullet: string) => {
      if (withList) {
        if (slide.subtitle) one({ x, y, w, h: 0.7 }, slide.subtitle, muted, 20, 12, { edit: "subtitle" });
        const top = y + (slide.subtitle ? 0.85 : 0.1);
        bullets({ x, y: top, w, h: 6.75 - top }, slide.bullets, color, 26, 9, bullet);
      } else {
        one({ x, y, w, h: Math.min(1.5, 6.8 - y) }, subtitle, muted, 22, 12, { edit: "subtitle" });
      }
    };

    // A wide photo would lose most of itself in a side panel: it fills the slide instead, the words
    // on a shade over its left side.
    const fullSlide = { x: 0, y: 0, w: SLIDE_W, h: SLIDE_H };
    if (slide.image && canGoBehindText(slide.image) && shownWhenFilling(slide.image, fullSlide) >= MIN_SHOWN_FULL && shownWhenFilling(slide.image, { w: SLIDE_W - 7.35, h: SLIDE_H }) < MIN_SHOWN) {
      picture(slide.image, fullSlide);
      // One even shade, deeper behind the words: no stripes.
      shape(fullSlide, t.dark, "rect", 0.3);
      shape({ x: 0, y: 0, w: 8.2, h: SLIDE_H }, t.dark, "rect", 0.7);
      const w = 6.6;
      const top = withList ? 0.95 : 2.05;
      shape({ x: M, y: top, w: 1.1, h: 0.09 }, glow.accent);
      one({ x: M, y: top + 0.3, w, h: withList ? 1.15 : 2.4 }, slide.title, t.onDark, big, 22, { edit: "title", heading: true, valign: "top" });
      listOrSubtitle(M, top + (withList ? 1.55 : 2.9), w, t.onDark, t.onDarkMuted, glow.accent);
      if (slide.image.credit) one({ x: SLIDE_W - 6.3, y: 6.95, w: 5.9, h: 0.35 }, slide.image.credit, t.onDarkMuted, 10, 8, { valign: "middle", align: "left" });
      return { background: t.dark, elements };
    }
    /** The picture on the right of an opening slide: filling its side, or whole within it. */
    const openingPicture = (image: SlideImage, x: number) => {
      const panel = { x, y: 0, w: SLIDE_W - x, h: SLIDE_H };
      return place(image, panel, { x: x + 0.45, y: 0.6, w: SLIDE_W - x - 0.9, h: SLIDE_H - 1.2 });
    };

    // Band: the title on a wide band of the accent color.
    if (frame === "band" && !slide.image && !withList) {
      const ink = onColor(t.accent, t.dark);
      darkMotif({ ...t, ...glow }, shape, 0.6);
      shape({ x: 0, y: 1.9, w: SLIDE_W, h: 3.5 }, t.accent);
      shape({ x: 0, y: 5.4, w: SLIDE_W, h: 0.12 }, glow.accent2);
      one({ x: M, y: 2.2, w: 11.2, h: 1.9 }, slide.title, ink, big + 4, 22, { edit: "title", heading: true, valign: "middle" });
      one({ x: M, y: 4.2, w: 11.2, h: 0.9 }, subtitle, ink, 22, 12, { edit: "subtitle", valign: "top" });
      return { background: t.dark, elements };
    }
    // Split: the left half in the accent color holds the words; the pattern or picture on the right.
    if (frame === "split") {
      const ink = onColor(t.accent, t.dark);
      const half = 6.4;
      if (slide.image) creditOver(slide.image, openingPicture(slide.image, half));
      else darkMotif({ ...t, ...glow }, shape);
      shape({ x: 0, y: 0, w: half, h: SLIDE_H }, t.accent);
      const top = withList ? 0.95 : 2.0;
      shape({ x: M, y: top, w: 1.1, h: 0.09 }, ink);
      one({ x: M, y: top + 0.3, w: half - M - 0.6, h: withList ? 1.3 : 2.5 }, slide.title, ink, big, 22, { edit: "title", heading: true, valign: "top" });
      listOrSubtitle(M, top + (withList ? 1.75 : 3.0), half - M - 0.6, ink, ink, ink);
      return { background: t.dark, elements };
    }
    // Magazine: a light page, a thin rule, a big title.
    if (frame === "magazine") {
      const pictureX = 7.35;
      const w = slide.image ? pictureX - M - 0.5 : 11.2;
      if (slide.image) creditOver(slide.image, openingPicture(slide.image, pictureX));
      shape({ x: M, y: 0.75, w: slide.image ? w : SLIDE_W - 2 * M, h: 0.025 }, t.ink);
      if (slide.layout !== "title") one({ x: M, y: 0.9, w: 4, h: 0.4 }, slide.layout === "closing" ? "Next" : `Part ${index + 1}`, readable(t.accent, t.bg, 4.5), 12, 9, { heading: true, valign: "top" });
      const top = withList ? 1.55 : 2.0;
      one({ x: M, y: top, w, h: withList ? 1.3 : 2.8 }, slide.title, t.ink, big + 10, 24, { edit: "title", heading: true, valign: "top" });
      shape({ x: M, y: top + (withList ? 1.45 : 2.95), w: 1.6, h: 0.05 }, t.accent);
      listOrSubtitle(M, top + (withList ? 1.75 : 3.25), w, t.ink, t.muted, t.accent);
      return { background: t.bg, elements };
    }
    // Centered: the words in the middle, the pattern faded behind them.
    if (frame === "centered" && !slide.image && !withList) {
      darkMotif({ ...t, ...glow }, shape, 0.6);
      shape({ x: SLIDE_W / 2 - 0.55, y: 2.0, w: 1.1, h: 0.09 }, glow.accent);
      one({ x: 1.2, y: 2.3, w: SLIDE_W - 2.4, h: 2.3 }, slide.title, t.onDark, big + 4, 22, { edit: "title", heading: true, align: "center", valign: "middle" });
      one({ x: 1.8, y: 4.8, w: SLIDE_W - 3.6, h: 1.2 }, subtitle, t.onDarkMuted, 22, 12, { edit: "subtitle", align: "center" });
      return { background: t.dark, elements };
    }
    // Classic (and sidebar): words on the left, the pattern or a picture on the right.
    const pictureX = 7.35;
    if (slide.image) {
      const box = openingPicture(slide.image, pictureX);
      if (box.x === pictureX) shape({ x: pictureX - 0.06, y: 0, w: 0.06, h: SLIDE_H }, glow.accent);
      if (slide.image.credit) one({ x: M, y: 6.95, w: pictureX - M - 0.3, h: 0.35 }, slide.image.credit, t.onDarkMuted, 10, 8, { valign: "middle" });
    } else {
      darkMotif({ ...t, ...glow }, shape);
    }
    // Text stays clear of the picture or the pattern; only the corner circles leave room for more.
    const narrow = Boolean(slide.image) || !["circles", "none"].includes(t.motif);
    const w = narrow ? pictureX - M - 0.5 : 9.1;
    const top = withList ? 0.95 : narrow ? 2.05 : 2.35;
    const titleH = withList ? 1.15 : narrow ? 2.4 : 1.9;
    shape({ x: M, y: top, w: 1.1, h: 0.09 }, glow.accent);
    one({ x: M, y: top + 0.3, w, h: titleH }, slide.title, t.onDark, big, 22, { edit: "title", heading: true, valign: "top" });
    listOrSubtitle(M, top + (withList ? 1.55 : titleH + 0.5), narrow ? w : 9.6, t.onDark, t.onDarkMuted, glow.accent);
    return { background: t.dark, elements };
  }

  // A found photo or illustration with nothing but a title fills the slide, the title over it...
  if (slide.layout === "image" && slide.image?.credit && !slide.bullets.length && (!canGoBehindText(slide.image) || shownWhenFilling(slide.image, { w: SLIDE_W, h: SLIDE_H }) < MIN_SHOWN_FULL)) {
    // ...unless it's tall: then it stands on the right, as wide as its shape needs, the title beside it.
    const panelW = panelWidth(slide.image, 3.6, 6.4);
    const box = place(slide.image, { x: SLIDE_W - panelW, y: 0, w: panelW, h: SLIDE_H }, { x: SLIDE_W - 6.4, y: 0.5, w: 6.0, h: SLIDE_H - 1 });
    creditOver(slide.image, box);
    lightMotif(t, shape);
    const w = box.x - M - 0.6;
    shape({ x: M, y: 2.2, w: 1.1, h: 0.09 }, t.accent);
    one({ x: M, y: 2.55, w, h: 2.8 }, slide.title, t.ink, 46, 22, { edit: "title", heading: true, valign: "top" });
    if (slide.subtitle) one({ x: M, y: 5.5, w, h: 0.9 }, slide.subtitle, t.muted, 18, 11, { edit: "subtitle" });
    pageNumber(t.muted, box.x - 1.2);
    return { background: darkSlide ? t.bg : t.surface, elements };
  }
  if (slide.layout === "image" && slide.image && canGoBehindText(slide.image) && !slide.bullets.length) {
    picture(slide.image, { x: 0, y: 0, w: SLIDE_W, h: SLIDE_H });
    // A light shade over the photo, a deeper one behind the title at the bottom: no stripes.
    shape({ x: 0, y: 0, w: SLIDE_W, h: SLIDE_H }, t.dark, "rect", 0.15);
    shape({ x: 0, y: 4.1, w: SLIDE_W, h: SLIDE_H - 4.1 }, t.dark, "rect", 0.75);
    shape({ x: M, y: 4.45, w: 1.1, h: 0.09 }, onDarkAccent(t).accent);
    one({ x: M, y: 4.75, w: 10.5, h: 1.35 }, slide.title, t.onDark, 40, 20, { edit: "title", heading: true, valign: "top" });
    if (slide.subtitle) one({ x: M, y: 6.15, w: 10.5, h: 0.55 }, slide.subtitle, t.onDarkMuted, 18, 11, { edit: "subtitle" });
    one({ x: M, y: 6.95, w: 9, h: 0.3 }, slide.image.credit ?? "", t.onDarkMuted, 10, 8, { valign: "middle" });
    return { background: t.dark, elements };
  }

  // Only a title: a big statement, never a blank slide.
  if (!hasBody(slide) || (slide.layout === "bullets" && !slide.bullets.length && !slide.subtitle)) {
    lightMotif(t, shape);
    const centered = frame === "centered";
    shape({ x: centered ? SLIDE_W / 2 - 0.55 : M, y: 2.2, w: 1.1, h: 0.09 }, t.accent);
    one({ x: centered ? 1.2 : M, y: 2.55, w: centered ? SLIDE_W - 2.4 : 11, h: 3.1 }, slide.title, t.ink, 58, 24, { edit: "title", heading: true, valign: "top", align: centered ? "center" : "left" });
    // While editing, the text a list or quote slide still needs can be typed in under the title.
    if (prompts && (slide.layout === "bullets" || slide.layout === "quote")) text({ x: centered ? 1.2 : M, y: 5.75, w: centered ? SLIDE_W - 2.4 : 11, h: 0.9 }, [], { edit: { field: slide.layout, raw: slide.layout === "bullets" ? [] : "" }, align: centered ? "center" : "left" });
    pageNumber(t.muted);
    return { background: darkSlide ? t.bg : t.surface, elements };
  }

  // A quote beside a picture.
  if (slide.layout === "quote" && slide.image) {
    const panelW = panelWidth(slide.image, 3.6, 5.2);
    const box = place(slide.image, { x: 0, y: 0, w: panelW, h: SLIDE_H }, { x: 0.5, y: 0.6, w: 4.6, h: SLIDE_H - 1.2 });
    const x = Math.max(4.3, box.x + box.w + 0.7);
    const w = SLIDE_W - x - M;
    if (slide.title) one({ x, y: 0.7, w, h: 0.9 }, slide.title, t.ink, 28, 16, { edit: "title", heading: true, valign: "middle" });
    shape({ x, y: 2.1, w: 0.09, h: 3.2 }, t.accent);
    one({ x: x + 0.45, y: 2.1, w: w - 0.45, h: 2.6 }, slide.quote, t.ink, 30, 14, { edit: "quote", italic: true, valign: "middle" });
    one({ x: x + 0.45, y: 4.85, w: w - 0.45, h: 0.5 }, slide.attribution, t.muted, 18, 11, { edit: "attribution", valign: "middle" });
    if (slide.image.credit) one({ x, y: 6.95, w: w - 1, h: 0.3 }, slide.image.credit, t.muted, 10, 8, { valign: "middle" });
    pageNumber(t.muted);
    return { background: t.bg, elements };
  }

  // Content slides. The frame sets where the title goes and how much room the content gets; a
  // picture on a slide that isn't a picture slide fills a panel on the right (or the sidebar).
  // A found photo or illustration beside bullets fills the panel too; the user's own pictures are shown whole.
  const side = slide.image && (slide.layout !== "image" || slide.image.credit) ? slide.image : null;
  // Beside the content, a picture fills a full-height panel when that suits its shape (the title
  // stays clear of it); otherwise it sits whole in a column on the right, under the title.
  const sidePanelW = side ? panelWidth(side, 3.6, 5.2) : 0;
  const asPanel = Boolean(side && canCrop(side) && shownWhenFilling(side, { w: sidePanelW, h: SLIDE_H }) >= MIN_SHOWN);
  const panelW = asPanel ? sidePanelW : 0;
  let L = M;
  let right = SLIDE_W - M;
  let y = 1.75;
  // The sidebar frame's colored bar holds the title on slides without a picture; with one, the
  // picture takes the right side and a thin bar keeps the look.
  if (frame === "sidebar" && !side) {
    const barW = 3.7;
    const bar = darkSlide ? mixColor(t.bg, t.ink, 0.1) : t.dark;
    shape({ x: 0, y: 0, w: barW, h: SLIDE_H }, bar);
    shape({ x: 0.45, y: 0.85, w: 0.8, h: 0.08 }, onDarkAccent(base).accent);
    one({ x: 0.45, y: 1.1, w: barW - 0.85, h: 2.7 }, slide.title, readable(base.onDark, bar, 7), 30, 16, { edit: "title", heading: true, valign: "top" });
    if (slide.subtitle && slide.layout !== "quote") one({ x: 0.45, y: 3.9, w: barW - 0.85, h: 1.0 }, slide.subtitle, readable(base.onDarkMuted, bar, 4.5), 16, 10, { edit: "subtitle" });
    L = barW + 0.55;
    y = 0.8;
  } else {
    if (frame === "sidebar") shape({ x: 0, y: 0, w: 0.22, h: SLIDE_H }, darkSlide ? mixColor(t.bg, t.ink, 0.1) : t.dark);
    if (side && asPanel) {
      const box = { x: SLIDE_W - panelW, y: 0, w: panelW, h: SLIDE_H };
      picture(side, box);
      creditOver(side, box);
      right = SLIDE_W - panelW - 0.5;
    }
    const titleW = right - L;
    if (frame === "band") {
      const bandColor = darkSlide ? mixColor(t.bg, t.ink, 0.12) : t.dark;
      shape({ x: 0, y: 0, w: SLIDE_W - panelW, h: 1.5 }, bandColor);
      shape({ x: 0, y: 1.5, w: SLIDE_W - panelW, h: 0.07 }, t.accent);
      one({ x: L, y: 0.28, w: titleW, h: 0.95 }, slide.title, readable(base.onDark, bandColor, 7), 32, 18, { edit: "title", heading: true, valign: "middle" });
      y = 1.95;
    } else if (frame === "magazine") {
      one({ x: L, y: 0.35, w: 2, h: 0.35 }, String(index + 1).padStart(2, "0"), readable(t.accent, t.bg, 4.5), 14, 10, { heading: true, valign: "middle" });
      one({ x: L, y: 0.7, w: titleW, h: 0.95 }, slide.title, t.ink, 34, 20, { edit: "title", heading: true, valign: "middle" });
      shape({ x: L, y: 1.72, w: titleW, h: 0.02 }, t.ink);
      y = 1.95;
    } else if (frame === "centered") {
      one({ x: L, y: 0.5, w: titleW, h: 0.95 }, slide.title, t.ink, 34, 20, { edit: "title", heading: true, align: "center", valign: "middle" });
      shape({ x: L + titleW / 2 - 0.45, y: 1.5, w: 0.9, h: 0.07 }, t.accent);
      y = 1.8;
    } else {
      if (frame === "split") shape({ x: 0, y: 0.55, w: 0.42, h: 0.95 }, t.accent);
      else lightMotif(t, shape);
      one({ x: L, y: 0.55, w: titleW, h: 0.95 }, slide.title, t.ink, 34, 20, { edit: "title", heading: true, valign: "middle" });
    }
    if (slide.subtitle && slide.layout !== "quote") {
      one({ x: L, y: y - 0.2, w: titleW, h: 0.6 }, slide.subtitle, t.muted, 18, 11, { edit: "subtitle", align: frame === "centered" ? "center" : "left" });
      y += 0.55;
    }
  }
  // Not a panel: the whole picture in a column on the right, as wide as its shape allows.
  let contentRight = right;
  if (side && !asPanel) {
    const shapeOf = side.height / side.width;
    // Steps and cards need room for their text beside the label, so their picture column is narrower.
    const rows = (slide.layout === "stats" ? slide.stats.length : slide.layout === "cards" ? slide.steps.length : 0) >= 3;
    const roomy = !rows && (slide.layout === "steps" || slide.layout === "cards") ? 0.8 : 1;
    const columnW = (shapeOf < 0.8 ? 5.4 : shapeOf < 1.2 ? 4.6 : 3.8) * roomy;
    const box = within(side, { x: right - columnW, y: y + 0.05, w: columnW, h: 6.75 - y - 0.05 });
    picture(side, box);
    creditOver(side, box);
    contentRight = box.x - 0.45;
  }
  const cw = contentRight - L;
  const h = 6.75 - y;
  // Three figures or cards beside a picture don't fit side by side: they stack as rows.
  const stacked = Boolean(side) && (slide.layout === "stats" ? slide.stats.length : slide.layout === "cards" ? slide.steps.length : 0) >= 3;

  if (slide.layout === "two_column") {
    const gap = 0.45;
    const w = slide.columns.length > 1 ? (cw - gap) / 2 : cw;
    const inner = w - 0.8;
    const headed = slide.columns.some((column) => column.heading);
    const bodyH = h - (headed ? 1.35 : 0.7);
    // Both columns use one text size, so they read as a pair.
    const size = Math.min(...slide.columns.map((column) => fit(column.bullets, inner, bodyH, 22, 8, { factor: body.w, gap: 12, bullet: true })));
    // The cards are as tall as their text needs, so short lists don't sit in empty boxes.
    const needed = Math.max(...slide.columns.map((column) => measure(column.bullets, inner, size, { factor: body.w, gap: 12, bullet: true }).height));
    const cardH = Math.min(h, Math.max(3.2, needed + (headed ? 1.6 : 0.9)));
    slide.columns.forEach((column, at) => {
      const x = L + at * (w + gap);
      shape({ x, y, w, h: cardH }, t.surface, "round");
      if (headed) one({ x: x + 0.4, y: y + 0.32, w: inner, h: 0.55 }, column.heading, t.accent, 20, 12, { edit: `columns.${at}.heading`, heading: true, valign: "middle" });
      text({ x: x + 0.4, y: y + (headed ? 1.05 : 0.35), w: inner, h: bodyH }, column.bullets.map((item) => ({ text: item, size, color: t.ink, font: t.font, bullet: t.accent })), { gap: 12, edit: { field: `columns.${at}.bullets`, raw: column.bullets } });
    });
  } else if (stacked && slide.layout === "stats") {
    // Beside a picture, three figures stack as rows: the figure on the left, what it means beside it.
    const gap = 0.22;
    const rowH = Math.min(1.5, (h - gap * (slide.stats.length - 1)) / slide.stats.length);
    const valueW = Math.min(2.6, cw * 0.36);
    const labelW = cw - valueW - 0.7;
    const size = Math.min(...slide.stats.map((item) => fit([item.value || "0"], valueW - 0.3, rowH - 0.2, 40, 16, { factor: headFactor })));
    const labelSize = Math.min(...slide.stats.map((item) => fit([item.label], labelW, rowH - 0.2, 18, 9, { factor: body.w })));
    const top0 = y + (h - (rowH * slide.stats.length + gap * (slide.stats.length - 1))) / 2.6;
    slide.stats.forEach((item, at) => {
      const top = top0 + at * (rowH + gap);
      shape({ x: L, y: top, w: cw, h: rowH }, t.surface, "round");
      text({ x: L + 0.25, y: top + 0.1, w: valueW - 0.3, h: rowH - 0.2 }, [{ text: item.value, size, color: t.accent, font: t.headingFont, bold: t.headingFont !== "impact" }], { valign: "middle", edit: field(`stats.${at}.value`, item.value) });
      text({ x: L + valueW + 0.2, y: top + 0.1, w: labelW, h: rowH - 0.2 }, [{ text: item.label, size: labelSize, color: t.ink, font: t.font }], { valign: "middle", edit: field(`stats.${at}.label`, item.label) });
    });
  } else if (stacked && slide.layout === "cards") {
    // Beside a picture, three cards stack as rows: an accent edge, the heading, its lines under it.
    const cards = slide.steps.slice(0, 3);
    const gap = 0.22;
    const rowH = Math.min(1.75, (h - gap * (cards.length - 1)) / cards.length);
    const inner = cw - 0.75;
    const heads = cards.map((item) => (t.upper ? item.label.toUpperCase() : item.label));
    const headSize = Math.min(...heads.map((value) => fit([value || "x"], inner, 0.5, 20, 11, { factor: headFactor })));
    const textSize = Math.min(...cards.map((item) => fit([item.detail || "x"], inner, rowH - 0.75, 16, 9, { factor: body.w })));
    const top0 = y + (h - (rowH * cards.length + gap * (cards.length - 1))) / 2.6;
    cards.forEach((item, at) => {
      const top = top0 + at * (rowH + gap);
      shape({ x: L, y: top, w: cw, h: rowH }, t.surface, "round");
      shape({ x: L, y: top, w: 0.09, h: rowH }, at % 2 ? t.accent2 : t.accent);
      text({ x: L + 0.4, y: top + 0.12, w: inner, h: 0.5 }, [{ text: heads[at], size: headSize, color: t.ink, font: t.headingFont, bold: t.headingFont !== "impact" }], { valign: "middle", edit: field(`steps.${at}.label`, item.label, t.upper) });
      text({ x: L + 0.4, y: top + 0.65, w: inner, h: rowH - 0.75 }, [{ text: item.detail, size: textSize, color: t.muted, font: t.font }], { edit: field(`steps.${at}.detail`, item.detail) });
    });
  } else if (slide.layout === "stats") {
    const gap = 0.4;
    const w = (cw - gap * (slide.stats.length - 1)) / slide.stats.length;
    const cardH = Math.min(h, slide.stats.some((item) => item.label.length > 40) ? 3.8 : 3);
    const top = y + (h - cardH) / 2.6;
    const size = Math.min(...slide.stats.map((item) => fit([item.value || "0"], w - 0.5, 1.2, 54, 18, { factor: headFactor })));
    const labelSize = Math.min(...slide.stats.map((item) => fit([item.label], w - 0.5, cardH - 2.1, 20, 9, { factor: body.w })));
    slide.stats.forEach((item, at) => {
      const x = L + at * (w + gap);
      shape({ x, y: top, w, h: cardH }, t.surface, "round");
      text({ x: x + 0.25, y: top + 0.45, w: w - 0.5, h: 1.2 }, [{ text: item.value, size, color: t.accent, font: t.headingFont, bold: t.headingFont !== "impact" }], { align: "center", valign: "middle", edit: field(`stats.${at}.value`, item.value) });
      text({ x: x + 0.25, y: top + 1.8, w: w - 0.5, h: cardH - 2.1 }, [{ text: item.label, size: labelSize, color: t.ink, font: t.font }], { align: "center", edit: field(`stats.${at}.label`, item.label) });
    });
  } else if (slide.layout === "steps") {
    const gap = 0.18;
    const rowH = Math.min(1.25, (h - gap * (slide.steps.length - 1)) / slide.steps.length);
    const dot = Math.min(0.6, rowH - 0.2);
    const labelW = 3.5;
    const x = L + 0.25 + dot + 0.3;
    const detailX = x + labelW + 0.3;
    const detailW = L + cw - 0.3 - detailX;
    const labelSize = Math.min(...slide.steps.map((item) => fit([item.label], item.detail ? labelW : labelW + detailW, rowH - 0.15, 20, 10, { factor: body.wb })));
    const detailSize = Math.min(...slide.steps.map((item) => fit([item.detail], detailW, rowH - 0.15, 17, 9, { factor: body.w })));
    slide.steps.forEach((item, at) => {
      const top = y + at * (rowH + gap);
      shape({ x: L, y: top, w: cw, h: rowH }, t.surface, "round");
      shape({ x: L + 0.25, y: top + (rowH - dot) / 2, w: dot, h: dot }, t.accent, t.corners === "square" ? "rect" : "circle");
      text({ x: L + 0.25, y: top + (rowH - dot) / 2, w: dot, h: dot }, [{ text: String(at + 1), size: 16, color: readable(t.bg, t.accent, 3), font: t.headingFont, bold: true }], { align: "center", valign: "middle" });
      text({ x, y: top + 0.05, w: item.detail ? labelW : labelW + detailW, h: rowH - 0.1 }, [{ text: item.label, size: labelSize, color: t.ink, font: t.font, bold: true }], { valign: "middle", edit: field(`steps.${at}.label`, item.label) });
      text({ x: detailX, y: top + 0.05, w: detailW, h: rowH - 0.1 }, [{ text: item.detail, size: detailSize, color: t.muted, font: t.font }], { valign: "middle", edit: field(`steps.${at}.detail`, item.detail) });
    });
  } else if (slide.layout === "cards") {
    // Side by side, each with an accent edge, a heading and a few lines.
    const cards = slide.steps.slice(0, 4);
    const gap = 0.35;
    const w = (cw - gap * (cards.length - 1)) / cards.length;
    const inner = w - 0.6;
    const heads = cards.map((item) => (t.upper ? item.label.toUpperCase() : item.label));
    const headSize = Math.min(...heads.map((value) => fit([value || "x"], inner, 0.95, 22, 12, { factor: headFactor })));
    const textSize = Math.min(...cards.map((item) => fit([item.detail || "x"], inner, h - 1.85, 22, 10, { factor: body.w })));
    const needed = Math.max(...cards.map((item) => measure([item.detail || "x"], inner, textSize, { factor: body.w }).height));
    // Tall enough to hold the slide, centred in the space under the title.
    const cardH = Math.min(h, Math.max(3.6, needed + 2));
    const top = y + (h - cardH) / 2.5;
    cards.forEach((item, at) => {
      const x = L + at * (w + gap);
      shape({ x, y: top, w, h: cardH }, t.surface, "round");
      shape({ x, y: top, w, h: 0.09 }, at % 2 ? t.accent2 : t.accent);
      text({ x: x + 0.3, y: top + 0.45, w: inner, h: 0.95 }, [{ text: heads[at], size: headSize, color: t.ink, font: t.headingFont, bold: t.headingFont !== "impact" }], { valign: "top", edit: field(`steps.${at}.label`, item.label, t.upper) });
      text({ x: x + 0.3, y: top + 1.55, w: inner, h: cardH - 1.8 }, [{ text: item.detail, size: textSize, color: t.muted, font: t.font }], { edit: field(`steps.${at}.detail`, item.detail) });
    });
  } else if (slide.layout === "quote") {
    shape({ x: L, y: 2, w: cw, h: 4.4 }, t.surface, "round");
    shape({ x: L + 0.6, y: 2.6, w: 0.09, h: 3.2 }, t.accent);
    one({ x: L + 1.05, y: 2.6, w: cw - 1.8, h: 2.4 }, slide.quote, t.ink, 30, 14, { edit: "quote", italic: true, valign: "middle" });
    one({ x: L + 1.05, y: 5.2, w: cw - 1.8, h: 0.6 }, slide.attribution, t.muted, 18, 11, { edit: "attribution", valign: "middle" });
  } else if (slide.layout === "chart") {
    // The chart sits on a card; a few takeaways, when there are any, go beside it.
    const side = slide.bullets.length ? 4.1 : 0;
    const cardX = L + (side ? side + 0.4 : 0);
    const cardW = cw - (side ? side + 0.4 : 0);
    shape({ x: cardX, y, w: cardW, h }, t.surface, "round");
    // Read again: while it is being edited the chart may be half typed.
    const chart = slide.chart ? normalizeChart(slide.chart) : null;
    if (chart) elements.push({ kind: "chart", chart, dark: luminance(t.surface) < 0.25, surface: t.surface, ink: t.ink, muted: t.muted, x: cardX + 0.3, y: y + 0.25, w: cardW - 0.6, h: h - 0.5 });
    else one({ x: cardX + 0.4, y: y + 0.4, w: cardW - 0.8, h: h - 0.8 }, "Add the chart's numbers in the editor.", t.muted, 18, 11, { align: "center", valign: "middle" });
    if (side) bullets({ x: L, y: y + 0.15, w: side, h: h - 0.15 }, slide.bullets, t.ink, 24, 12);
  } else if (slide.layout === "image" && slide.image && !side) {
    const boxW = slide.bullets.length ? Math.min(6.4, cw * 0.55) : cw;
    const credit = slide.image.credit ? 0.35 : 0;
    const scale = Math.min(boxW / slide.image.width, (h - 0.1 - credit) / slide.image.height);
    const w = slide.image.width * scale;
    const imageH = slide.image.height * scale;
    const left = L + cw - boxW;
    const top = slide.bullets.length ? y + 0.1 : y + (h - credit - imageH) / 2;
    elements.push({ kind: "image", src: slide.image.url, alt: slide.image.alt, fit: "contain", aspect: slide.image.height / slide.image.width, x: left + (boxW - w) / 2, y: top, w, h: imageH });
    if (slide.image.credit) one({ x: left + (boxW - w) / 2, y: top + imageH + 0.05, w, h: 0.3 }, slide.image.credit, t.muted, 10, 8, { valign: "middle" });
    if (slide.bullets.length) bullets({ x: L, y: y + 0.1, w: cw - boxW - 0.5, h: h - 0.1 }, slide.bullets, t.ink, 20, 10);
  } else {
    bullets({ x: L, y: y + 0.15, w: cw, h: h - 0.15 }, slide.bullets, t.ink, 28, 10);
  }
  pageNumber(t.muted, right - 0.8);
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

/** The content-slide colors of a dark canvas: the dark background, light text, visible accents. */
function darkCanvas(t: DeckStyle): DeckStyle {
  const bg = t.dark;
  const surface = mixColor(bg, t.onDark, 0.08);
  const { accent, accent2 } = onDarkAccent(t);
  return { ...t, bg, surface, ink: readable(t.onDark, surface, 7), muted: readable(t.onDarkMuted, surface, 4.5), accent: readable(accent, surface, 3), accent2 };
}

/** Text that reads on a fill of `color`: white, or the style's dark color, whichever stands out more. */
function onColor(color: string, dark: string) {
  return contrastRatio("FFFFFF", color) >= contrastRatio(dark, color) ? readable("FFFFFF", color, 4.5) : readable(dark, color, 4.5);
}

/** The style's pattern on the right of a dark slide; `fade` (0 to 1) sinks it toward the background. */
function darkMotif(t: DeckStyle, shape: DrawShape, fade = 0) {
  drawDarkMotif(t, fade ? (box, fill, kind, opacity) => shape(box, mixColor(fill, t.dark, fade), kind, opacity) : shape);
}

/** Wave rows and stripe offsets: fixed, so every render matches. */
const OFFSETS = [0, 1.3, 0.45, 2.1, 0.9, 1.7, 0.2, 1.05, 2.4, 0.6];

function drawDarkMotif(t: DeckStyle, shape: DrawShape) {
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
    case "stripes":
      // Bars of different lengths running off the right edge.
      OFFSETS.forEach((offset, at) => shape({ x: 8.0 + offset, y: 0.45 + at * 0.68, w: SLIDE_W - 8.0 - offset, h: 0.34 }, at % 3 === 0 ? t.accent : at % 3 === 1 ? faint : t.accent2));
      return;
    case "blocks": {
      // A grid of colored panels, Mondrian style, with dark gaps between.
      const g = 0.1;
      for (const [x, y, w, h, color] of [[8.0, 0, 2.6, 3.2, t.accent], [10.6 + g, 0, 2.63 - g, 1.55, t.accent2], [10.6 + g, 1.55 + g, 2.63 - g, 1.65 - g, faint], [8.0, 3.2 + g, 1.6, 4.3 - g, faint], [9.6 + g, 3.2 + g, 3.73 - g, 2.3, t.accent], [9.6 + g, 5.5 + 2 * g, 1.8, 2.0 - 2 * g, t.accent2], [11.4 + 2 * g, 5.5 + 2 * g, 1.93 - 2 * g, 2.0 - 2 * g, faint]] as const) {
        shape({ x, y, w, h }, color);
      }
      return;
    }
    case "arcs":
      // Rings spreading from the bottom-right corner.
      [5.6, 4.6, 3.6, 2.6, 1.6].forEach((r, at) => shape({ x: SLIDE_W - r, y: SLIDE_H - r, w: r * 2, h: r * 2 }, at % 2 ? t.dark : at === 4 ? t.accent2 : mixColor(t.dark, t.accent, 0.4 + at * 0.15), "circle"));
      return;
    case "halftone":
      // Dots that grow toward the right edge.
      for (let row = 0; row < 12; row++) for (let col = 0; col < 10; col++) {
        const size = 0.04 + col * 0.034;
        shape({ x: 8.1 + col * 0.52 + (0.26 - size / 2), y: 0.35 + row * 0.6 + (0.26 - size / 2), w: size, h: size }, (row + col) % 9 === 0 ? t.accent2 : t.accent, "circle");
      }
      return;
    case "waves":
      // Rolling hills of overlapping circles along the bottom.
      [[5.3, faint, 0], [5.9, t.accent2, 0.6], [6.5, t.accent, 0.2]].forEach(([y, color, shift]) => {
        for (let x = 6.6 - (shift as number); x < SLIDE_W + 0.5; x += 1.5) shape({ x, y: y as number, w: 2.0, h: 2.0 }, color as string, "circle");
      });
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
    case "stripes":
      [[0.9, t.accent], [0.55, t.accent2], [0.3, t.accent]].forEach(([w, color], at) => shape({ x: SLIDE_W - (w as number), y: 0.25 + at * 0.16, w: w as number, h: 0.08 }, color as string));
      return;
    case "blocks":
      shape({ x: SLIDE_W - 0.75, y: 0, w: 0.45, h: 0.3 }, t.accent);
      shape({ x: SLIDE_W - 0.25, y: 0, w: 0.25, h: 0.3 }, t.accent2);
      shape({ x: SLIDE_W - 0.75, y: 0.36, w: 0.75, h: 0.12 }, t.accent2 === t.accent ? t.muted : t.accent);
      return;
    case "arcs":
      shape({ x: -0.6, y: -0.6, w: 1.2, h: 1.2 }, t.accent, "circle");
      shape({ x: -0.3, y: -0.3, w: 0.6, h: 0.6 }, t.bg, "circle");
      return;
    case "halftone":
      for (let at = 0; at < 6; at++) shape({ x: M + at * 0.2, y: 7.18 - at * 0.012, w: 0.05 + at * 0.025, h: 0.05 + at * 0.025 }, t.accent, "circle");
      return;
    case "waves":
      for (let x = -0.4; x < 2.2; x += 0.55) shape({ x, y: 7.25, w: 0.7, h: 0.7 }, t.accent, "circle");
      return;
    case "none":
      return;
    default:
      shape({ x: 0, y: 0, w: 0.2, h: SLIDE_H }, t.accent);
  }
}
