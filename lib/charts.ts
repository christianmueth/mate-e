/**
 * Charts in briefings and slides. A chart is a small JSON spec (written by the model from
 * figures in the material, or typed by the person) and is drawn here as SVG text, so the
 * page, downloads and slides all show the same picture. Safe on client and server.
 *
 * In a briefing a chart is a fenced block:  ```chart {"type":"bar", ...} ```
 * Every piece of text that goes into the SVG is escaped, so the output can be put into a
 * page as HTML.
 */

export const CHART_TYPES = ["bar", "line", "pie"] as const;
export type ChartType = (typeof CHART_TYPES)[number];
export type ChartSeries = { name: string; values: Array<number | null> };
export type ChartSpec = { type: ChartType; title: string; unit: string; labels: string[]; series: ChartSeries[]; source: string };

export const MAX_CHART_LABELS = 24;
export const MAX_CHART_SERIES = 4;
export const MAX_PIE_SLICES = 6;

/** What the model is told about charts, shared by every prompt that can write one. */
export const CHART_FORMAT = `{"type": "bar" | "line" | "pie", "title": "<what it shows>", "unit": "<$, %, or a word such as hours; empty if none>", "labels": ["<category or period>", ...], "series": [{"name": "<what is measured>", "values": [<one number per label>]}], "source": "<where the numbers come from>"}
- "bar" compares amounts across categories; "line" shows change over time (labels in time order); "pie" shows parts of one whole (one series, 2 to 6 parts that add up to the whole).
- 2 to ${MAX_CHART_LABELS} labels and 1 to ${MAX_CHART_SERIES} series. Values are plain numbers (no symbols or commas); use null where a value is unknown.
- Only chart numbers that are in the material or in a source you cite. Never estimate, invent or fill in numbers to make a chart.`;

// Categorical colors in a fixed order, checked for color-blind separation on light and dark surfaces.
const LIGHT_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"];
const DARK_COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23"];

export type ChartOptions = {
  /** Width of the drawing in its own units; text sizes are in the same units. */
  width?: number;
  /** Fixed height (the plot fills what is left); otherwise it fits the chart. */
  height?: number;
  font?: number;
  dark?: boolean;
  /** Draw the chart's title inside the picture (off when the page shows it). */
  title?: boolean;
  surface?: string;
  ink?: string;
  muted?: string;
};

// ---------------------------------------------------------------------------
// Reading a spec

const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown) => (Array.isArray(value) ? value : []);

function text(value: unknown, max: number) {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value)
    .replace(/\s+/g, " ")
    .replace(/[\u0000-\u001f\u007f\ufffe\uffff]/g, "")
    .trim()
    .slice(0, max)
    .replace(/[\uD800-\uDFFF]/gu, "")
    .trim();
}

/** A number from a model or a person: 1200, "1,200", "$1.2k", "45%", "(30)". */
export function chartNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  let raw = value.trim().replace(/[\s,$€£¥%]/g, "");
  if (!raw) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(raw)) {
    sign = -1;
    raw = raw.slice(1, -1);
  }
  const match = /^([-+]?\d*\.?\d+)([kmb])?$/i.exec(raw);
  if (!match) return null;
  const scale = { k: 1e3, m: 1e6, b: 1e9 }[(match[2] || "").toLowerCase() as "k" | "m" | "b"] ?? 1;
  const number = Number(match[1]) * scale * sign;
  return Number.isFinite(number) ? number : null;
}

const isNumber = (value: number | null): value is number => typeof value === "number" && Number.isFinite(value);

/** A clean chart, or null when there is too little to draw. Pie charts that don't fit become bars. */
export function normalizeChart(value: unknown): ChartSpec | null {
  const raw = record(value);
  let type: ChartType = CHART_TYPES.includes(raw.type as ChartType) ? (raw.type as ChartType) : raw.type === "column" || raw.type === "bars" ? "bar" : raw.type === "donut" || raw.type === "doughnut" ? "pie" : "bar";
  let labels = list(raw.labels).slice(0, MAX_CHART_LABELS).map((item) => text(item, 60));
  let series = list(raw.series)
    .slice(0, MAX_CHART_SERIES)
    .map((item, at) => {
      const entry = record(item);
      return { name: text(entry.name, 60) || (at ? `Series ${at + 1}` : ""), values: list(entry.values).slice(0, labels.length).map(chartNumber) };
    })
    .map((entry) => ({ ...entry, values: labels.map((_, at) => entry.values[at] ?? null) }))
    .filter((entry) => entry.values.some(isNumber));
  // Drop labels no series has a number for.
  const keep = labels.map((label, at) => Boolean(label) && series.some((entry) => isNumber(entry.values[at])));
  labels = labels.filter((_, at) => keep[at]);
  series = series.map((entry) => ({ ...entry, values: entry.values.filter((_, at) => keep[at]) }));
  if (labels.length < 2 || !series.length) return null;
  if (type === "pie") {
    const values = series[0].values;
    const fits = series.length === 1 && labels.length <= MAX_PIE_SLICES && values.every((item) => isNumber(item) && item >= 0) && values.filter((item) => (item ?? 0) > 0).length >= 2;
    if (!fits) type = "bar";
  }
  return { type, title: text(raw.title, 140), unit: text(raw.unit, 20), labels, series, source: text(raw.source, 200) };
}

export function parseChartJson(json: string): ChartSpec | null {
  try {
    return normalizeChart(JSON.parse(json.trim()));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Numbers as text

const CURRENCY = /^[$€£¥]$/;

function compact(value: number) {
  const size = Math.abs(value);
  const short = (n: number, suffix: string) => `${value < 0 ? "-" : ""}${(Math.abs(n) >= 100 ? Math.abs(n).toFixed(0) : Math.abs(n).toFixed(1)).replace(/\.0$/, "")}${suffix}`;
  if (size >= 1e9) return short(value / 1e9, "B");
  if (size >= 1e6) return short(value / 1e6, "M");
  if (size >= 1e4) return short(value / 1e3, "K");
  return value.toLocaleString("en-US", { maximumFractionDigits: size < 10 ? 2 : size < 100 ? 1 : 0 });
}

/** A value with its unit: "$1.2M", "45%", "12 hours". `full` keeps every digit. */
export function formatChartValue(value: number, unit: string, full = false) {
  const number = full ? value.toLocaleString("en-US", { maximumFractionDigits: 4 }) : compact(value);
  if (CURRENCY.test(unit)) return number.startsWith("-") ? `-${unit}${number.slice(1)}` : `${unit}${number}`;
  if (unit === "%") return `${number}%`;
  return unit ? `${number} ${unit}` : number;
}

/** Axis ticks carry only symbols; a word unit is said once, under the title. */
function tickText(value: number, unit: string) {
  return CURRENCY.test(unit) || unit === "%" ? formatChartValue(value, unit) : compact(value);
}

function niceTicks(low: number, high: number, count = 5) {
  if (low === high) {
    high = low === 0 ? 1 : low + Math.abs(low) * 0.5;
    if (low > 0) low = 0;
  }
  const raw = (high - low) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normal = raw / magnitude;
  const step = (normal <= 1 ? 1 : normal <= 2 ? 2 : normal <= 2.5 ? 2.5 : normal <= 5 ? 5 : 10) * magnitude;
  const ticks: number[] = [];
  for (let value = Math.floor(low / step) * step; value <= Math.ceil(high / step) * step + step / 2; value += step) ticks.push(Number(value.toPrecision(12)));
  return ticks;
}

// ---------------------------------------------------------------------------
// Drawing

export function escapeXml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const r1 = (value: number) => Math.round(value * 10) / 10;
const width = (value: string, size: number, bold = false) => value.length * size * (bold ? 0.6 : 0.56);

function clip(value: string, room: number, size: number) {
  if (width(value, size) <= room) return value;
  const chars = Math.max(1, Math.floor(room / (size * 0.56)) - 1);
  return `${value.slice(0, chars).trimEnd()}…`;
}

/** Wraps text into at most `lines` lines that fit `room`. */
function wrap(value: string, room: number, size: number, lines: number, bold = false) {
  const out: string[] = [];
  let current = "";
  for (const word of value.split(" ")) {
    const next = current ? `${current} ${word}` : word;
    if (width(next, size, bold) <= room || !current) current = next;
    else {
      out.push(current);
      current = word;
    }
  }
  if (current) out.push(current);
  if (out.length > lines) {
    out.length = lines;
    out[lines - 1] = clip(`${out[lines - 1]}…`, room, size);
  }
  return out;
}

/** The series colors, in order, for a light or dark surface (hex with "#"). */
export function chartColors(dark: boolean) {
  return dark ? DARK_COLORS : LIGHT_COLORS;
}

/** A plain-words description of a chart, for screen readers and alt text. */
export function chartSummary(spec: ChartSpec) {
  const kind = spec.type === "line" ? "Line chart" : spec.type === "pie" ? "Pie chart" : "Bar chart";
  const series = spec.series.map((entry) => entry.name).filter(Boolean).join(", ");
  return `${kind}${spec.title ? `: ${spec.title}` : ""}. ${spec.labels.length} ${spec.type === "line" ? "points" : "items"}${series ? `, showing ${series}` : ""}.`;
}

export function chartSvg(spec: ChartSpec, options: ChartOptions = {}): string {
  const dark = Boolean(options.dark);
  const colors = chartColors(dark);
  const ink = options.ink ?? (dark ? "#f1f5f9" : "#1e293b");
  const muted = options.muted ?? (dark ? "#a3b1c6" : "#64748b");
  const surface = options.surface ?? (dark ? "#1e293b" : "#ffffff");
  const grid = dark ? "#3b4a61" : "#e2e8f0";
  const f = options.font ?? 13;
  const s = f / 13;
  const W = options.width ?? 640;
  const small = f * 0.85;
  const parts: string[] = [];
  const say = (x: number, y: number, value: string, size: number, color: string, extra = "") =>
    parts.push(`<text x="${r1(x)}" y="${r1(y)}" font-size="${r1(size)}" fill="${color}"${extra}>${escapeXml(value)}</text>`);

  // Header: title, the unit when it is a word, and a legend when there is more than one series.
  let y = 0;
  if (options.title !== false && spec.title) {
    for (const row of wrap(spec.title, W, f * 1.15, 2, true)) {
      y += f * 1.4;
      say(0, y, row, f * 1.15, ink, ' font-weight="700"');
    }
  }
  const wordUnit = spec.unit && !CURRENCY.test(spec.unit) && spec.unit !== "%";
  if (wordUnit && spec.type !== "pie") {
    y += f * 1.35;
    say(0, y, `Values in ${spec.unit}`, small, muted);
  }
  if (spec.series.length > 1 && spec.type !== "pie") {
    y += f * 0.5;
    let x = 0;
    let rowTop = y;
    spec.series.forEach((entry, at) => {
      const name = clip(entry.name, W * 0.45, small);
      const itemW = 10 * s + 6 * s + width(name, small) + 16 * s;
      if (x > 0 && x + itemW > W) {
        x = 0;
        rowTop += f * 1.5;
      }
      parts.push(`<rect x="${r1(x)}" y="${r1(rowTop + f * 0.35)}" width="${r1(10 * s)}" height="${r1(10 * s)}" rx="${r1(2 * s)}" fill="${colors[at]}"/>`);
      say(x + 16 * s, rowTop + f * 1.1, name, small, ink);
      x += itemW;
    });
    y = rowTop + f * 1.5;
  }
  if (y > 0) y += f * 0.6;

  const footer = spec.source ? f * 1.8 : 0;
  const body = { top: y, height: options.height ? Math.max(f * 6, options.height - y - footer) : 0 };
  let bottom: number;
  if (spec.type === "pie") bottom = drawPie(spec, parts, { W, f, s, top: body.top, height: body.height, colors, ink, muted, surface });
  else if (spec.type === "line") bottom = drawLine(spec, parts, { W, f, s, top: body.top, height: body.height, colors, ink, muted, surface, grid });
  else bottom = drawBars(spec, parts, { W, f, s, top: body.top, height: body.height, colors, ink, muted, surface, grid });

  let H = bottom;
  if (spec.source) {
    H += f * 1.8;
    say(0, H - f * 0.4, clip(`Source: ${spec.source}`, W, f * 0.8), f * 0.8, muted);
  }
  if (options.height) H = Math.max(H, options.height);
  const label = escapeXml(chartSummary(spec));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r1(W)} ${r1(H)}" width="${r1(W)}" height="${r1(H)}" role="img" aria-label="${label}" font-family="Arial, Helvetica, sans-serif" style="max-width:100%;height:auto;overflow:visible">${parts.join("")}</svg>`;
}

type Draw = { W: number; f: number; s: number; top: number; height: number; colors: string[]; ink: string; muted: string; surface: string; grid?: string };

function tooltip(lines: string[]) {
  return `<title>${escapeXml(lines.join("\n"))}</title>`;
}

/** A bar's path: square at the baseline, a small rounded cap at the data end. */
function barPath(x: number, y: number, w: number, h: number, end: "top" | "bottom" | "right" | "left", radius: number) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2, end === "left" || end === "right" ? h / 2 : w / 2, end === "left" || end === "right" ? w : h));
  const [X, Y, R, B] = [r1(x), r1(y), r1(x + w), r1(y + h)];
  const q = r1(r);
  switch (end) {
    case "top": return `M${X} ${B}V${r1(y + r)}A${q} ${q} 0 0 1 ${r1(x + r)} ${Y}H${r1(x + w - r)}A${q} ${q} 0 0 1 ${R} ${r1(y + r)}V${B}Z`;
    case "bottom": return `M${X} ${Y}V${r1(y + h - r)}A${q} ${q} 0 0 0 ${r1(x + r)} ${B}H${r1(x + w - r)}A${q} ${q} 0 0 0 ${R} ${r1(y + h - r)}V${Y}Z`;
    case "right": return `M${X} ${Y}H${r1(x + w - r)}A${q} ${q} 0 0 1 ${R} ${r1(y + r)}V${r1(y + h - r)}A${q} ${q} 0 0 1 ${r1(x + w - r)} ${B}H${X}Z`;
    default: return `M${R} ${Y}H${r1(x + r)}A${q} ${q} 0 0 0 ${X} ${r1(y + r)}V${r1(y + h - r)}A${q} ${q} 0 0 0 ${r1(x + r)} ${B}H${R}Z`;
  }
}

function seriesName(spec: ChartSpec, at: number) {
  return spec.series[at].name || spec.title || "Value";
}

function drawBars(spec: ChartSpec, parts: string[], d: Draw): number {
  const { W, f, s, top, colors, ink, muted, grid } = d;
  const small = f * 0.85;
  const n = spec.labels.length;
  const k = spec.series.length;
  const values = spec.series.flatMap((entry) => entry.values).filter(isNumber);
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const low = ticks[0];
  const high = ticks[ticks.length - 1];
  const tickLabels = ticks.map((value) => tickText(value, spec.unit));
  const gap = 2 * s;
  const cap = 24 * s;
  const radius = 4 * s;

  // Columns while the category names fit under them; otherwise bars across with names on the left.
  const columnLeft = Math.max(...tickLabels.map((item) => width(item, small))) + 10 * s;
  const band = (W - columnLeft - 4) / n;
  const across = n > 10 || spec.labels.some((label) => width(label, small) > band - 6 * s);

  if (!across) {
    const labelRoom = f * 2;
    const plotH = d.height ? d.height - labelRoom : f * 17;
    const plotTop = top + f * 0.9;
    const plotBottom = top + plotH;
    const left = columnLeft;
    const yOf = (value: number) => plotBottom - ((value - low) / (high - low)) * (plotBottom - plotTop);
    ticks.forEach((value, at) => {
      parts.push(`<line x1="${r1(left)}" x2="${r1(W)}" y1="${r1(yOf(value))}" y2="${r1(yOf(value))}" stroke="${value === 0 ? muted : grid}" stroke-width="${value === 0 ? 1 : 0.75}" shape-rendering="crispEdges"/>`);
      parts.push(`<text x="${r1(left - 8 * s)}" y="${r1(yOf(value) + small * 0.35)}" font-size="${r1(small)}" fill="${muted}" text-anchor="end">${escapeXml(tickLabels[at])}</text>`);
    });
    const barW = Math.max(2 * s, Math.min(cap, (band * 0.72 - gap * (k - 1)) / k));
    const groupW = barW * k + gap * (k - 1);
    const valueLabels = k === 1 && n <= 12;
    spec.labels.forEach((label, i) => {
      const center = left + band * (i + 0.5);
      spec.series.forEach((entry, j) => {
        const value = entry.values[i];
        if (!isNumber(value)) return;
        const x = center - groupW / 2 + j * (barW + gap);
        const base = yOf(0);
        const end = yOf(value);
        const tip = `${label}: ${formatChartValue(value, spec.unit, true)}${k > 1 ? ` (${seriesName(spec, j)})` : ""}`;
        parts.push(`<g><path d="${barPath(x, Math.min(base, end), barW, Math.max(0.5, Math.abs(base - end)), value >= 0 ? "top" : "bottom", radius)}" fill="${colors[j]}"/><rect x="${r1(x - gap)}" y="${r1(plotTop)}" width="${r1(barW + gap * 2)}" height="${r1(plotBottom - plotTop)}" fill="transparent">${tooltip([tip])}</rect></g>`);
        if (valueLabels) {
          const shown = formatChartValue(value, spec.unit);
          if (width(shown, f * 0.8) <= band - 2 * s) parts.push(`<text x="${r1(center)}" y="${r1(value >= 0 ? end - 5 * s : end + f * 0.95)}" font-size="${r1(f * 0.8)}" fill="${ink}" text-anchor="middle">${escapeXml(shown)}</text>`);
        }
      });
      parts.push(`<text x="${r1(center)}" y="${r1(plotBottom + f * 1.35)}" font-size="${r1(small)}" fill="${muted}" text-anchor="middle">${escapeXml(clip(label, band - 4 * s, small))}</text>`);
    });
    return plotBottom + labelRoom;
  }

  // Bars across.
  const labelW = Math.min(W * 0.38, Math.max(...spec.labels.map((label) => width(label, small))) + 10 * s);
  const valueW = k === 1 ? Math.max(...values.map((value) => width(formatChartValue(value, spec.unit), f * 0.8))) + 8 * s : 8 * s;
  const negativeRoom = low < 0 && k === 1 ? valueW : 0;
  const left = labelW + 4 * s + negativeRoom;
  const right = W - valueW;
  const tickRoom = k === 1 ? 0 : f * 1.6;
  const rowH = d.height ? Math.max(f * 1.2, Math.min(f * 3, (d.height - tickRoom) / n)) : Math.max(f * 2, (k * 14 + 10) * s);
  const plotTop = top;
  const plotBottom = top + rowH * n;
  const xOf = (value: number) => left + ((value - low) / (high - low)) * (right - left);
  ticks.forEach((value, at) => {
    parts.push(`<line x1="${r1(xOf(value))}" x2="${r1(xOf(value))}" y1="${r1(plotTop)}" y2="${r1(plotBottom)}" stroke="${value === 0 ? muted : grid}" stroke-width="${value === 0 ? 1 : 0.75}" shape-rendering="crispEdges"/>`);
    if (tickRoom) parts.push(`<text x="${r1(xOf(value))}" y="${r1(plotBottom + f * 1.2)}" font-size="${r1(small)}" fill="${muted}" text-anchor="middle">${escapeXml(tickLabels[at])}</text>`);
  });
  const barH = Math.max(2 * s, Math.min(cap, (rowH * 0.72 - gap * (k - 1)) / k));
  const groupH = barH * k + gap * (k - 1);
  spec.labels.forEach((label, i) => {
    const middle = plotTop + rowH * (i + 0.5);
    parts.push(`<text x="0" y="${r1(middle + small * 0.35)}" font-size="${r1(small)}" fill="${ink}">${escapeXml(clip(label, labelW - 8 * s, small))}</text>`);
    spec.series.forEach((entry, j) => {
      const value = entry.values[i];
      if (!isNumber(value)) return;
      const yTop = middle - groupH / 2 + j * (barH + gap);
      const base = xOf(0);
      const end = xOf(value);
      const tip = `${label}: ${formatChartValue(value, spec.unit, true)}${k > 1 ? ` (${seriesName(spec, j)})` : ""}`;
      parts.push(`<g><path d="${barPath(Math.min(base, end), yTop, Math.max(0.5, Math.abs(end - base)), barH, value >= 0 ? "right" : "left", radius)}" fill="${colors[j]}"/><rect x="${r1(left)}" y="${r1(yTop - gap)}" width="${r1(right - left)}" height="${r1(barH + gap * 2)}" fill="transparent">${tooltip([tip])}</rect></g>`);
      if (k === 1) {
        const shown = formatChartValue(value, spec.unit);
        parts.push(`<text x="${r1(value >= 0 ? end + 5 * s : end - 5 * s)}" y="${r1(middle + f * 0.28)}" font-size="${r1(f * 0.8)}" fill="${ink}" text-anchor="${value >= 0 ? "start" : "end"}">${escapeXml(shown)}</text>`);
      }
    });
  });
  return plotBottom + tickRoom;
}

function drawLine(spec: ChartSpec, parts: string[], d: Draw): number {
  const { W, f, s, top, colors, ink, muted, surface, grid } = d;
  const small = f * 0.85;
  const n = spec.labels.length;
  const k = spec.series.length;
  const values = spec.series.flatMap((entry) => entry.values).filter(isNumber);
  let low = Math.min(...values);
  const high = Math.max(...values);
  if (low >= 0 && low < high * 0.5) low = 0;
  const ticks = niceTicks(low, high);
  const yLow = ticks[0];
  const yHigh = ticks[ticks.length - 1];
  const tickLabels = ticks.map((value) => tickText(value, spec.unit));
  const left = Math.max(...tickLabels.map((item) => width(item, small))) + 10 * s;
  const lastValues = spec.series.map((entry) => [...entry.values].reverse().find(isNumber) ?? null);
  const endW = Math.max(0, ...lastValues.filter(isNumber).map((value) => width(formatChartValue(value, spec.unit), f * 0.8))) + 14 * s;
  const right = W - endW;
  const labelRoom = f * 2;
  const plotH = d.height ? d.height - labelRoom : f * 17;
  const plotTop = top + f * 0.5;
  const plotBottom = top + plotH;
  const step = n > 1 ? (right - left - 12 * s) / (n - 1) : 0;
  const xOf = (at: number) => left + 6 * s + at * step;
  const yOf = (value: number) => plotBottom - ((value - yLow) / (yHigh - yLow)) * (plotBottom - plotTop);

  ticks.forEach((value, at) => {
    parts.push(`<line x1="${r1(left)}" x2="${r1(right)}" y1="${r1(yOf(value))}" y2="${r1(yOf(value))}" stroke="${value === yLow ? muted : grid}" stroke-width="${value === yLow ? 1 : 0.75}" shape-rendering="crispEdges"/>`);
    parts.push(`<text x="${r1(left - 8 * s)}" y="${r1(yOf(value) + small * 0.35)}" font-size="${r1(small)}" fill="${muted}" text-anchor="end">${escapeXml(tickLabels[at])}</text>`);
  });
  // Every k-th period name, so they never overlap.
  const longest = Math.max(...spec.labels.map((label) => width(label, small)));
  const every = Math.max(1, Math.ceil((longest + 12 * s) / Math.max(1, step)));
  spec.labels.forEach((label, at) => {
    if (at % every !== 0) return;
    parts.push(`<text x="${r1(xOf(at))}" y="${r1(plotBottom + f * 1.35)}" font-size="${r1(small)}" fill="${muted}" text-anchor="middle">${escapeXml(clip(label, Math.max(step * every - 6 * s, 30 * s), small))}</text>`);
  });

  spec.series.forEach((entry, j) => {
    let path = "";
    let pen = false;
    entry.values.forEach((value, at) => {
      if (!isNumber(value)) {
        pen = false;
        return;
      }
      path += `${pen ? "L" : "M"}${r1(xOf(at))} ${r1(yOf(value))}`;
      pen = true;
    });
    if (k === 1 && entry.values.every(isNumber)) {
      parts.push(`<path d="${path}L${r1(xOf(n - 1))} ${r1(yOf(yLow))}L${r1(xOf(0))} ${r1(yOf(yLow))}Z" fill="${colors[j]}" fill-opacity="0.1"/>`);
    }
    parts.push(`<path d="${path}" fill="none" stroke="${colors[j]}" stroke-width="${r1(2 * s)}" stroke-linejoin="round" stroke-linecap="round"/>`);
    const lastAt = entry.values.map((value, at) => (isNumber(value) ? at : -1)).filter((at) => at >= 0).pop();
    if (lastAt !== undefined) parts.push(`<circle cx="${r1(xOf(lastAt))}" cy="${r1(yOf(entry.values[lastAt] as number))}" r="${r1(4 * s)}" fill="${colors[j]}" stroke="${surface}" stroke-width="${r1(2 * s)}"/>`);
  });

  // End values, when they sit far enough apart to read.
  const ends = lastValues.map((value, j) => ({ value, j })).filter((item): item is { value: number; j: number } => isNumber(item.value)).sort((a, b) => yOf(a.value) - yOf(b.value));
  const apart = ends.every((item, at) => at === 0 || yOf(item.value) - yOf(ends[at - 1].value) >= f * 1.1);
  if (apart) {
    for (const item of ends) {
      const entry = spec.series[item.j];
      const lastAt = entry.values.map((value, at) => (isNumber(value) ? at : -1)).filter((at) => at >= 0).pop() ?? n - 1;
      parts.push(`<text x="${r1(xOf(lastAt) + 9 * s)}" y="${r1(yOf(item.value) + f * 0.3)}" font-size="${r1(f * 0.8)}" fill="${ink}">${escapeXml(formatChartValue(item.value, spec.unit))}</text>`);
    }
  }

  // Hover targets: one column per period with every series' value.
  spec.labels.forEach((label, at) => {
    const lines = [label, ...spec.series.map((entry, j) => (isNumber(entry.values[at]) ? `${k > 1 ? `${seriesName(spec, j)}: ` : ""}${formatChartValue(entry.values[at] as number, spec.unit, true)}` : "")).filter(Boolean)];
    const x = n > 1 ? xOf(at) - step / 2 : left;
    parts.push(`<rect x="${r1(Math.max(left, x))}" y="${r1(plotTop)}" width="${r1(n > 1 ? step : right - left)}" height="${r1(plotBottom - plotTop)}" fill="transparent">${tooltip(lines)}</rect>`);
  });
  return plotBottom + labelRoom;
}

function drawPie(spec: ChartSpec, parts: string[], d: Draw): number {
  const { W, f, s, top, colors, ink, muted, surface } = d;
  const values = spec.series[0].values.map((value) => (isNumber(value) && value > 0 ? value : 0));
  const total = values.reduce((sum, value) => sum + value, 0) || 1;
  const size = d.height ? Math.min(d.height, W * 0.5) : Math.min(W * 0.42, f * 17);
  const R = size / 2;
  const inner = R * 0.58;
  const cx = R;
  const cy = top + R;
  let angle = -Math.PI / 2;
  const point = (radius: number, a: number) => `${r1(cx + radius * Math.cos(a))} ${r1(cy + radius * Math.sin(a))}`;
  values.forEach((value, at) => {
    if (!value) return;
    const sweep = (value / total) * Math.PI * 2;
    const end = angle + sweep;
    const large = sweep > Math.PI ? 1 : 0;
    const path = sweep >= Math.PI * 2 - 1e-6
      ? `M${point(R, angle)}A${r1(R)} ${r1(R)} 0 1 1 ${point(R, angle + Math.PI)}A${r1(R)} ${r1(R)} 0 1 1 ${point(R, angle)}Z`
      : `M${point(R, angle)}A${r1(R)} ${r1(R)} 0 ${large} 1 ${point(R, end)}L${point(inner, end)}A${r1(inner)} ${r1(inner)} 0 ${large} 0 ${point(inner, angle)}Z`;
    const share = Math.round((value / total) * 1000) / 10;
    parts.push(`<path d="${path}" fill="${colors[at]}" stroke="${surface}" stroke-width="${r1(2 * s)}" stroke-linejoin="round">${tooltip([`${spec.labels[at]}: ${formatChartValue(value, spec.unit, true)} (${share}%)`])}</path>`);
    angle = end;
  });

  // Key: swatch, name, value and share.
  const keyX = size + 24 * s;
  const room = W - keyX;
  const rowH = f * 1.7;
  const keyTop = cy - (values.length * rowH) / 2;
  spec.labels.forEach((label, at) => {
    const y = keyTop + rowH * at;
    const share = `${Math.round((values[at] / total) * 1000) / 10}%`;
    const amount = formatChartValue(spec.series[0].values[at] ?? 0, spec.unit);
    const right = spec.unit === "%" ? amount : `${amount} · ${share}`;
    parts.push(`<rect x="${r1(keyX)}" y="${r1(y + rowH / 2 - 5 * s)}" width="${r1(10 * s)}" height="${r1(10 * s)}" rx="${r1(2 * s)}" fill="${colors[at]}"/>`);
    parts.push(`<text x="${r1(keyX + 16 * s)}" y="${r1(y + rowH / 2 + f * 0.33)}" font-size="${r1(f * 0.9)}" fill="${ink}">${escapeXml(clip(label, room - 24 * s - width(right, f * 0.85), f * 0.9))}</text>`);
    parts.push(`<text x="${r1(W)}" y="${r1(y + rowH / 2 + f * 0.33)}" font-size="${r1(f * 0.85)}" fill="${muted}" text-anchor="end">${escapeXml(right)}</text>`);
  });
  return Math.max(top + size, keyTop + rowH * values.length) + f * 0.4;
}

// ---------------------------------------------------------------------------
// The numbers as a table (shown under a chart on request, and in Word and text downloads)

export function chartTableHtml(spec: ChartSpec) {
  const head = spec.series.length === 1 ? [spec.series[0].name || "Value"] : spec.series.map((entry) => entry.name);
  const rows = spec.labels.map((label, at) => `<tr><td>${escapeXml(label)}</td>${spec.series.map((entry) => `<td>${isNumber(entry.values[at]) ? escapeXml(formatChartValue(entry.values[at] as number, spec.unit, true)) : "–"}</td>`).join("")}</tr>`);
  return `<table><thead><tr><th></th>${head.map((name) => `<th>${escapeXml(name)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

export function chartPlainText(spec: ChartSpec) {
  const lines = spec.labels.map((label, at) => `- ${label}: ${spec.series.map((entry) => (isNumber(entry.values[at]) ? `${spec.series.length > 1 ? `${entry.name} ` : ""}${formatChartValue(entry.values[at] as number, spec.unit, true)}` : "")).filter(Boolean).join(", ")}`);
  return [spec.title ? `Chart: ${spec.title}` : "Chart", ...lines, spec.source ? `Source: ${spec.source}` : ""].filter(Boolean).join("\n");
}

// ---------------------------------------------------------------------------
// Charts inside briefing HTML: a code block marked as a chart becomes the picture.

const CHART_BLOCK = /<pre[^>]*>\s*<code[^>]*class="[^"]*\blanguage-chart\b[^"]*"[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi;

function decodeEntities(value: string) {
  return value
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

export type ChartHtmlMode = "page" | "image" | "table";

/** The figure for one chart: the drawing (inline or as a picture) and/or its numbers as a table. */
export function chartFigureHtml(spec: ChartSpec, mode: ChartHtmlMode) {
  const caption = spec.title ? `<figcaption><strong>${escapeXml(spec.title)}</strong></figcaption>` : "";
  if (mode === "table") return `<figure class="mate-chart">${caption}${chartTableHtml(spec)}${spec.source ? `<p><em>Source: ${escapeXml(spec.source)}</em></p>` : ""}</figure>`;
  const svg = chartSvg(spec);
  if (mode === "image") return `<figure class="mate-chart"><img src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}" alt="${escapeXml(chartSummary(spec))}"></figure>`;
  return `<figure class="mate-chart">${svg}<details><summary>Show the numbers</summary>${chartTableHtml(spec)}</details></figure>`;
}

/** Swaps chart code blocks in (already sanitized) HTML for charts. Blocks that can't be read stay as they are. */
export function renderChartBlocks(html: string, mode: ChartHtmlMode) {
  if (!html.includes("language-chart")) return html;
  return html.replace(CHART_BLOCK, (block, body: string) => {
    const spec = parseChartJson(decodeEntities(body));
    return spec ? chartFigureHtml(spec, mode) : block;
  });
}

/** Chart fences in markdown as plain words (emails, previews). */
export function chartFencesToText(markdown: string) {
  return markdown.replace(/```chart\s*\n([\s\S]*?)```/g, (block, body: string) => {
    const spec = parseChartJson(body);
    return spec ? chartPlainText(spec) : block;
  });
}
