import PptxGenJS from "pptxgenjs";
import { slideElements, SLIDE_H, SLIDE_W, type Presentation } from "@/lib/presentationContent";

/** The PowerPoint file of a presentation: real text boxes and shapes, so it can be edited there. */

const FONT = "Arial";
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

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
  pptx.theme = { headFontFace: FONT, bodyFontFace: FONT };

  const urls = [...new Set(presentation.slides.flatMap((slide) => (slide.layout === "image" && slide.image ? [slide.image.url] : [])))];
  const images = new Map(await Promise.all(urls.map(async (url) => [url, await imageData(url)] as const)));

  presentation.slides.forEach((slide, index) => {
    const page = pptx.addSlide();
    const { background, elements } = slideElements(slide, presentation.theme, index);
    page.background = { color: background };
    for (const element of elements) {
      const { x, y, w, h } = element;
      if (element.kind === "shape") {
        const type = element.shape === "circle" ? pptx.ShapeType.ellipse : element.shape === "round" ? pptx.ShapeType.roundRect : pptx.ShapeType.rect;
        page.addShape(type, { x, y, w, h, fill: { color: element.fill }, line: { color: element.fill, width: 0 }, ...(element.shape === "round" ? { rectRadius: 0.16 } : {}) });
      } else if (element.kind === "image") {
        const data = images.get(element.src);
        if (data) page.addImage({ data, x, y, w, h, altText: element.alt || "Picture" });
      } else {
        page.addText(
          element.paras.map((para, at) => ({
            text: para.text,
            options: {
              fontSize: para.size,
              color: para.color,
              bold: Boolean(para.bold),
              italic: Boolean(para.italic),
              paraSpaceAfter: at < element.paras.length - 1 ? element.gap : 0,
              breakLine: at < element.paras.length - 1,
              ...(para.bullet ? { bullet: { indent: Math.round(para.size * 1.1) } } : {}),
            },
          })),
          { x, y, w, h, margin: 0, fontFace: FONT, align: element.align, valign: element.valign, wrap: true },
        );
      }
    }
    if (slide.notes) page.addNotes(slide.notes);
  });

  const file = await pptx.write({ outputType: "nodebuffer" });
  return Buffer.isBuffer(file) ? file : Buffer.from(file as ArrayBuffer);
}
