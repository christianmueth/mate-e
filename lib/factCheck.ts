import type { Presentation, Slide } from "@/lib/presentationContent";

/**
 * Keeps a generated deck to the facts it was given. Every figure on a slide (amounts, percentages,
 * counts, years, chart values) must appear in the user's material, project, files or the web
 * research, allowing only for the rounding the slide shows ("1.5m" for 1,523,000) and for "k",
 * "m" and "bn" shorthand. Quotes must be found word for word. What can't be confirmed is listed
 * for the editor to fix, and whatever is still left afterwards is taken off the slides.
 */

const MULTIPLIERS: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, mm: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, tn: 1e12, trillion: 1e12 };
// A number (with thousands separators or decimals), and the shorthand or unit right after it.
const NUMBER = /(?<![\p{L}\p{N}.,])([$€£¥₹]\s?)?(\d{1,3}(?:[,\u00a0\u202f ]\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)(\s?%|\s?(?:percent|per cent|k|thousand|mn|mm|m|million|bn|b|billion|tn|t|trillion|x)\b)?/giu;

type Figure = { raw: string; value: number; step: number; unit: string; currency: string };
/** A value the sources state, with its currency symbol ("" when none). */
export type SourceValue = { value: number; currency: string };

function figures(text: string): Figure[] {
  const found: Figure[] = [];
  for (const match of text.replace(/\[\d{1,2}\]/g, " ").replace(/\b24\/7\b/g, " ").matchAll(NUMBER)) {
    let digits = match[2].replace(/[\u00a0\u202f ]/g, "");
    // "1,5" is a decimal comma; "1,500" is thousands.
    digits = /^\d+,\d{1,2}$/.test(digits) ? digits.replace(",", ".") : digits.replace(/,/g, "");
    const value = Number(digits);
    if (!Number.isFinite(value)) continue;
    const decimals = digits.includes(".") ? digits.split(".")[1].length : 0;
    const unit = (match[3] ?? "").trim().toLowerCase();
    found.push({ raw: match[0].trim(), value, step: 10 ** -decimals, unit, currency: (match[1] ?? "").trim() });
  }
  return found;
}

/** Every value a figure in the sources could stand for (with and without its shorthand, as a share or a percentage). */
export function sourceValues(text: string): SourceValue[] {
  const values = new Map<string, SourceValue>();
  const add = (value: number, currency: string) => values.set(`${currency}${value}`, { value, currency });
  for (const figure of figures(text)) {
    add(figure.value, figure.currency);
    const multiplier = MULTIPLIERS[figure.unit];
    if (multiplier) add(figure.value * multiplier, figure.currency);
    if (figure.unit === "%" || figure.unit.startsWith("per")) add(figure.value / 100, "");
  }
  return [...values.values()];
}

/** A figure worth checking: small plain counts ("3 steps", "1 in 5") and list numbers are too common to mean anything. */
function matters(figure: Figure) {
  return Boolean(figure.currency) || Boolean(figure.unit) || figure.step < 1 || figure.value > 10;
}

function supported(figure: Figure, all: SourceValue[]) {
  // An amount in one currency isn't confirmed by a figure in another.
  const values = all.filter((item) => !figure.currency || !item.currency || item.currency === figure.currency).map((item) => item.value);
  const multiplier = MULTIPLIERS[figure.unit] ?? 1;
  // The slide's own rounding: "1.5m" covers 1.45m to 1.55m; "40,000" means 40,000...
  const candidates = [
    { value: figure.value * multiplier, tolerance: (figure.step * multiplier) / 2 },
    { value: figure.value, tolerance: figure.step / 2 },
    ...(figure.unit === "%" || figure.unit.startsWith("per") ? [{ value: figure.value / 100, tolerance: figure.step / 200 }] : []),
  ];
  // ...but never more than 10% off, so "2m" isn't a rounding of 1,523,000.
  return candidates.some(({ value, tolerance }) => values.some((source) => Math.abs(source - value) <= Math.min(tolerance, Math.abs(value) * 0.1) + Math.abs(value) * 1e-9));
}

/** The figures in a piece of slide text that the sources don't contain. */
export function unsupportedFigures(text: string, values: SourceValue[]) {
  return figures(text).filter((figure) => matters(figure) && !supported(figure, values)).map((figure) => figure.raw);
}

/** A chart value the sources don't contain (charts take plain numbers, so a share may be 0.25 for 25%). */
function chartValueSupported(value: number, all: SourceValue[]) {
  const values = all.map((item) => item.value);
  const text = String(value);
  const decimals = text.includes(".") ? text.split(".")[1].length : 0;
  const tolerance = 10 ** -decimals / 2;
  if (Math.abs(value) <= 10 && decimals === 0) return true;
  return [value, value / 100, value * 100].some((candidate, at) => values.some((source) => Math.abs(source - candidate) <= (at === 0 ? tolerance : at === 1 ? tolerance / 100 : tolerance * 100) + Math.abs(candidate) * 1e-9));
}

const words = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}']+/gu, " ").trim();

/** A quotation is only kept when the sources have those words, in that order. */
export function quoteFound(quote: string, sourceText: string) {
  const wanted = words(quote);
  return !wanted || words(sourceText).includes(wanted);
}

export type FactIssue = { slide: number; text: string; figures: string[] };

/** Each line of each slide with figures (or a quote) the sources don't have, for the editor to fix. */
export function factIssues(presentation: Presentation, sourceText: string): FactIssue[] {
  const values = sourceValues(sourceText);
  const issues: FactIssue[] = [];
  presentation.slides.forEach((slide, index) => {
    const lines = [
      slide.title, slide.subtitle, ...slide.bullets, ...slide.columns.flatMap((column) => [column.heading, ...column.bullets]),
      ...slide.stats.map((stat) => `${stat.value} ${stat.label}`), ...slide.steps.map((step) => `${step.label}: ${step.detail}`),
      ...slide.notes.split(/(?<=[.!?])\s+/),
    ];
    for (const text of lines) {
      const missing = unsupportedFigures(text, values);
      if (missing.length) issues.push({ slide: index + 1, text: text.slice(0, 200), figures: missing });
    }
    if (slide.chart) {
      const missing = slide.chart.series.flatMap((series) => series.values).filter((value): value is number => typeof value === "number" && !chartValueSupported(value, values));
      if (missing.length) issues.push({ slide: index + 1, text: `chart "${slide.chart.title}"`, figures: missing.map(String) });
    }
    if (slide.quote && !quoteFound(slide.quote, sourceText)) issues.push({ slide: index + 1, text: `quote "${slide.quote.slice(0, 160)}"`, figures: ["a quotation not found in the material"] });
  });
  return issues;
}

/** Whether a slide still says something after lines were taken off it. */
export function hasContent(slide: Slide) {
  switch (slide.layout) {
    case "title": case "section": return Boolean(slide.title);
    case "stats": return slide.stats.length > 0;
    case "cards": case "steps": return slide.steps.length > 0;
    case "two_column": return slide.columns.some((column) => column.bullets.length);
    case "chart": return Boolean(slide.chart) || slide.bullets.length > 0;
    case "quote": return Boolean(slide.quote);
    case "image": return Boolean(slide.image);
    default: return slide.bullets.length > 0 || Boolean(slide.image);
  }
}

/**
 * Takes every unconfirmed figure and quotation off the slides: the line, stat, card or step that
 * holds it, a chart with an unconfirmed value, a sentence of the speaker notes. A content slide
 * whose title states an unconfirmed figure goes, and so does a slide left with nothing on it.
 * Returns how many items were removed.
 */
export function removeUnsupported(presentation: Presentation, sourceText: string) {
  const values = sourceValues(sourceText);
  const bad = (text: string) => unsupportedFigures(text, values).length > 0;
  let removed = 0;
  const keep = <T,>(items: T[], ok: (item: T) => boolean) => {
    const kept = items.filter(ok);
    removed += items.length - kept.length;
    return kept;
  };
  presentation.slides = presentation.slides.filter((slide, index) => {
    slide.bullets = keep(slide.bullets, (text) => !bad(text));
    slide.columns = slide.columns.map((column) => ({ ...column, bullets: keep(column.bullets, (text) => !bad(text)) }));
    slide.stats = keep(slide.stats, (stat) => !bad(`${stat.value} ${stat.label}`));
    slide.steps = keep(slide.steps, (step) => !bad(`${step.label} ${step.detail}`));
    if (slide.subtitle && bad(slide.subtitle)) { slide.subtitle = ""; removed++; }
    if (slide.notes) slide.notes = keep(slide.notes.split(/(?<=[.!?])\s+/), (sentence) => !bad(sentence)).join(" ");
    if (slide.chart && slide.chart.series.some((series) => series.values.some((value) => typeof value === "number" && !chartValueSupported(value, values)))) {
      slide.chart = null;
      removed++;
      if (slide.layout === "chart") slide.layout = slide.image ? "image" : "bullets";
    }
    if (slide.quote && !quoteFound(slide.quote, sourceText)) {
      slide.quote = "";
      slide.attribution = "";
      removed++;
    }
    if (bad(slide.title)) {
      removed++;
      if (index === 0) slide.title = slide.title.replace(/\s*[:\-–—,]?\s*[^:\-–—,]*\d[^:\-–—,]*$/, "").trim() || "Presentation";
      else if (slide.layout === "closing") slide.title = "Next steps";
      else return false;
    }
    return index === 0 || hasContent(slide);
  });
  return removed;
}

// --- Claims, line by line ------------------------------------------------------------------------

export type DeckLine = { id: string; text: string };
export type LineFix = { id: string; replace: string };

/** Every line of a deck with an id ("s3.b2" is slide 3's second bullet), for a line-by-line check. */
export function deckLines(presentation: Presentation): DeckLine[] {
  return presentation.slides.flatMap((slide, index) => {
    const s = `s${index + 1}`;
    return [
      { id: `${s}.title`, text: slide.title },
      { id: `${s}.subtitle`, text: slide.subtitle },
      ...slide.bullets.map((text, at) => ({ id: `${s}.b${at + 1}`, text })),
      ...slide.columns.flatMap((column, c) => [{ id: `${s}.col${c + 1}.h`, text: column.heading }, ...column.bullets.map((text, at) => ({ id: `${s}.col${c + 1}.b${at + 1}`, text }))]),
      ...slide.stats.map((stat, at) => ({ id: `${s}.stat${at + 1}`, text: `${stat.value} | ${stat.label}` })),
      ...slide.steps.map((step, at) => ({ id: `${s}.item${at + 1}`, text: `${step.label} | ${step.detail}` })),
      { id: `${s}.quote`, text: slide.quote ? `"${slide.quote}" (${slide.attribution})` : "" },
      { id: `${s}.notes`, text: slide.notes },
    ].filter((line) => line.text.trim());
  });
}

/**
 * Applies a checker's fixes: each line rewritten, or removed when the fix is empty. A content
 * slide whose title had to go is dropped, and so is a slide left with nothing on it. Returns how
 * many lines changed.
 */
export function applyLineFixes(presentation: Presentation, fixes: LineFix[]) {
  const byId = new Map(fixes.filter((fix) => typeof fix?.id === "string").map((fix) => [fix.id, typeof fix.replace === "string" ? fix.replace.replace(/\s+/g, " ").trim().slice(0, 400) : ""]));
  if (!byId.size) return 0;
  let changed = 0;
  const pair = (text: string) => { const [a, ...b] = text.split("|"); return [a.trim(), b.join("|").trim()] as const; };
  presentation.slides = presentation.slides.filter((slide, index) => {
    const s = `s${index + 1}`;
    const fix = (id: string) => (byId.has(id) ? (changed++, byId.get(id)!) : null);
    const title = fix(`${s}.title`);
    if (title !== null) {
      if (title) slide.title = title;
      else if (index > 0) return false;
    }
    const subtitle = fix(`${s}.subtitle`);
    if (subtitle !== null) slide.subtitle = subtitle;
    slide.bullets = slide.bullets.flatMap((text, at) => { const next = fix(`${s}.b${at + 1}`); return next === null ? [text] : next ? [next] : []; });
    slide.columns = slide.columns.map((column, c) => {
      const heading = fix(`${s}.col${c + 1}.h`);
      return { heading: heading || column.heading, bullets: column.bullets.flatMap((text, at) => { const next = fix(`${s}.col${c + 1}.b${at + 1}`); return next === null ? [text] : next ? [next] : []; }) };
    });
    slide.stats = slide.stats.flatMap((stat, at) => { const next = fix(`${s}.stat${at + 1}`); if (next === null) return [stat]; const [value, label] = pair(next); return value ? [{ value: value.slice(0, 24), label }] : []; });
    slide.steps = slide.steps.flatMap((step, at) => { const next = fix(`${s}.item${at + 1}`); if (next === null) return [step]; const [label, detail] = pair(next); return label ? [{ label, detail }] : []; });
    const quote = fix(`${s}.quote`);
    if (quote !== null && quote !== `"${slide.quote}" (${slide.attribution})`) { slide.quote = ""; slide.attribution = ""; }
    const notes = fix(`${s}.notes`);
    if (notes !== null) slide.notes = notes;
    return index === 0 || hasContent(slide);
  });
  return changed;
}
