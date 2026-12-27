import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import { chartColors, chartSummary, type ChartSpec } from "@/lib/charts";
import { deckStyle, FONTS, slideElements, SLIDE_H, SLIDE_W, type ObjectShape, type Presentation, type SlideObject } from "@/lib/presentationContent";

/** The user's own text boxes, shapes and pictures, as real PowerPoint objects. */
function addObject(pptx: PptxGenJS, page: PptxGenJS.Slide, item: SlideObject, images: Map<string, string | null>) {
  const { x, y, w, h } = item;
  const rotate = item.rotate || undefined;
  if (item.kind === "image") {
    const data = item.image ? images.get(item.image.url) : null;
    if (data) page.addImage({ data, x, y, w, h, rotate, altText: item.image?.alt || "Picture" });
    return;
  }
  const types: Record<ObjectShape, PptxGenJS.SHAPE_NAME> = { rect: pptx.ShapeType.rect, round: pptx.ShapeType.roundRect, ellipse: pptx.ShapeType.ellipse, triangle: pptx.ShapeType.triangle, diamond: pptx.ShapeType.diamond, arrow: pptx.ShapeType.rightArrow, star: pptx.ShapeType.star5, line: pptx.ShapeType.line };
  const fill = item.fill ? { color: item.fill } : { type: "none" as const };
  const line = item.line && item.lineWidth > 0 ? { color: item.line, width: item.lineWidth } : { type: "none" as const };
  if (item.kind === "shape" && item.shape === "line") {
    page.addShape(pptx.ShapeType.line, { x, y, w, h, rotate, line: { color: item.line || "000000", width: item.lineWidth || 1 } });
    return;
  }
  const shape = item.kind === "shape" ? types[item.shape ?? "rect"] : undefined;
  if (!item.text.trim()) {
    if (shape) page.addShape(shape, { x, y, w, h, rotate, fill, line, ...(item.shape === "round" ? { rectRadius: Math.min(w, h) * 0.16 } : {}) });
    return;
  }
  const lines = item.text.split("\n");
  page.addText(
    lines.map((text, at) => ({ text, options: { breakLine: at < lines.length - 1, ...(item.bullets && text.trim() ? { bullet: true } : {}) } })),
    {
      x, y, w, h, rotate, ...(shape ? { shape } : {}), fill, line,
      fontFace: FONTS[item.font].ppt, fontSize: item.size, color: item.color, bold: item.bold, italic: item.italic,
      ...(item.underline ? { underline: { style: "sng" as const } } : {}),
      align: item.align, valign: item.valign, wrap: true, margin: item.kind === "text" ? 4 : 6,
    },
  );
}

/** Slides the user hid stay in the file, hidden there too (PowerPoint's "Hide slide"). */
async function hideSlides(file: Buffer, hidden: number[]) {
  if (!hidden.length) return file;
  const zip = await JSZip.loadAsync(file);
  for (const at of hidden) {
    const name = `ppt/slides/slide${at + 1}.xml`;
    const xml = await zip.file(name)?.async("string");
    if (xml && !/<p:sld\b[^>]*\bshow=/.test(xml)) zip.file(name, xml.replace(/<p:sld\b/, `<p:sld show="0"`));
  }
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}

/** The PowerPoint file of a presentation: real text boxes and shapes, so it can be edited there. */

const FONT = "Arial";
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

/** A real PowerPoint chart, so the numbers can be edited there. */
function addChart(pptx: PptxGenJS, page: PptxGenJS.Slide, chart: ChartSpec, box: { x: number; y: number; w: number; h: number }, look: { dark: boolean; ink: string; muted: string }) {
  const colors = chartColors(look.dark).map((color) => color.slice(1).toUpperCase());
  const data = chart.series.map((entry) => ({ name: entry.name || chart.title || "Value", labels: chart.labels, values: entry.values.map((value) => value ?? 0) }));
  // Whole numbers get no decimals; "#,##0.##" would leave a stray dot ("60,000.").
  const whole = chart.series.every((entry) => entry.values.every((value) => value === null || Number.isInteger(value)));
  const number = whole ? "#,##0" : "#,##0.0#";
  const format = chart.unit === "%" ? `${number}"%"` : /^[$€£¥]$/.test(chart.unit) ? `"${chart.unit}"${number}` : number;
  const common = {
    ...box,
    altText: chartSummary(chart),
    showTitle: Boolean(chart.title),
    title: chart.title,
    titleFontFace: FONT,
    titleFontSize: 18,
    titleColor: look.ink,
    showLegend: chart.series.length > 1 || chart.type === "pie",
    legendPos: chart.type === "pie" ? ("r" as const) : ("t" as const),
    legendFontFace: FONT,
    legendFontSize: 16,
    legendColor: look.ink,
    chartColors: colors.slice(0, chart.type === "pie" ? chart.labels.length : chart.series.length),
  };
  if (chart.type === "pie") {
    page.addChart(pptx.ChartType.doughnut, data.slice(0, 1), { ...common, holeSize: 58, showPercent: true, showValue: false, dataLabelColor: "FFFFFF", dataLabelFontSize: 15, dataBorder: { pt: 1.5, color: look.dark ? "1E293B" : "FFFFFF" } });
    return;
  }
  const axes = {
    catAxisLabelColor: look.muted,
    catAxisLabelFontFace: FONT,
    catAxisLabelFontSize: 15,
    valAxisLabelColor: look.muted,
    valAxisLabelFontFace: FONT,
    valAxisLabelFontSize: 15,
    valAxisLabelFormatCode: format,
    valGridLine: { color: look.dark ? "3B4A61" : "E2E8F0", size: 0.75 },
    catGridLine: { style: "none" as const },
  };
  if (chart.type === "line") {
    page.addChart(pptx.ChartType.line, data, { ...common, ...axes, lineSize: 2, lineDataSymbol: "circle", lineDataSymbolSize: 6 });
    return;
  }
  const across = chart.labels.length > 10 || chart.labels.some((label) => label.length > 14);
  page.addChart(pptx.ChartType.bar, data, {
    ...common,
    ...axes,
    barDir: across ? "bar" : "col",
    barGrouping: "clustered",
    barGapWidthPct: 60,
    // First item at the top. pptxgenjs writes this value as given; its types only list "minMax".
    ...(across ? { catAxisOrientation: "maxMin" as "minMax" } : {}),
    showValue: chart.series.length === 1,
    dataLabelPosition: "outEnd",
    dataLabelColor: look.ink,
    dataLabelFontSize: 15,
    dataLabelFormatCode: format,
  });
}

/** Pictures are put in the file itself, so it works offline. URLs were checked when the deck was saved. */
async function imageData(url: string) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    const type = response.headers.get("content-type")?.split(";")[0] ?? "";
    if (!response.ok || !type.startsWith("image/")) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    return bytes.length <= MAX_IMAGE_BYTES ? `${type};base64,${bytes.toString("base64")}` : null;
  } catch {
    return null;
  }
}

export async function presentationToPptx(title: string, presentation: Presentation): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "MATE_E", width: SLIDE_W, height: SLIDE_H });
  pptx.layout = "MATE_E";
  pptx.author = "Mate-E";
  pptx.company = "Mate-E";
  pptx.title = title;
  const style = deckStyle(presentation);
  pptx.theme = { headFontFace: FONTS[style.headingFont].ppt, bodyFontFace: FONTS[style.font].ppt };

  const urls = [...new Set(presentation.slides.flatMap((slide) => [...(slide.image ? [slide.image.url] : []), ...(slide.objects ?? []).flatMap((item) => (item.image ? [item.image.url] : []))]))];
  const images = new Map(await Promise.all(urls.map(async (url) => [url, await imageData(url)] as const)));

  presentation.slides.forEach((slide, index) => {
    const page = pptx.addSlide();
    const { background, elements, objects } = slideElements(slide, style, index);
    page.background = { color: background };
    for (const element of elements) {
      const { x, y, w, h } = element;
      if (element.kind === "shape") {
        const type = element.shape === "circle" ? pptx.ShapeType.ellipse : element.shape === "round" ? pptx.ShapeType.roundRect : pptx.ShapeType.rect;
        const transparency = element.opacity !== undefined ? Math.round((1 - element.opacity) * 100) : 0;
        page.addShape(type, { x, y, w, h, fill: { color: element.fill, transparency }, line: { color: element.fill, width: 0, transparency }, ...(element.shape === "round" ? { rectRadius: 0.16 } : {}) });
      } else if (element.kind === "chart") {
        addChart(pptx, page, element.chart, { x, y, w, h }, { dark: element.dark, ink: element.ink, muted: element.muted });
      } else if (element.kind === "image") {
        const data = images.get(element.src);
        // "cover" fills the box and crops the picture's edges, as the page preview does.
        // pptxgenjs crops from the picture's own proportions (w and h) to the box (sizing).
        if (data) page.addImage(element.fit === "cover" ? { data, x, y, w, h: w * element.aspect, altText: element.alt || "Picture", sizing: { type: "cover", w, h } } : { data, x, y, w, h, altText: element.alt || "Picture" });
      } else {
        page.addText(
          element.paras.map((para, at) => ({
            text: para.text,
            options: {
              fontSize: para.size,
              fontFace: FONTS[para.font].ppt,
              color: para.color,
              bold: Boolean(para.bold),
              italic: Boolean(para.italic),
              ...(para.underline ? { underline: { style: "sng" as const } } : {}),
              paraSpaceAfter: at < element.paras.length - 1 ? element.gap : 0,
              breakLine: at < element.paras.length - 1,
              ...(para.bullet ? { bullet: { indent: Math.round(para.size * 1.1) } } : {}),
            },
          })),
          { x, y, w, h, margin: 0, fontFace: element.paras[0]?.font ? FONTS[element.paras[0].font].ppt : FONT, align: element.align, valign: element.valign, wrap: true },
        );
      }
    }
    for (const item of objects) addObject(pptx, page, item, images);
    if (slide.notes) page.addNotes(slide.notes);
  });

  const file = await pptx.write({ outputType: "nodebuffer" });
  const buffer = Buffer.isBuffer(file) ? file : Buffer.from(file as ArrayBuffer);
  return hideSlides(buffer, presentation.slides.flatMap((slide, at) => (slide.hidden ? [at] : [])));
}
