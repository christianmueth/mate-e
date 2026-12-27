/**
 * Editing a deck by hand, as in PowerPoint: new slides from a layout, text boxes, shapes and
 * pictures, duplicating, arranging, aligning, and find and replace. Pure functions, safe on the
 * client and the server; the page keeps every result in its undo history.
 */

import { emptySlide, SLIDE_H, SLIDE_W, type FontId, type ObjectShape, type Presentation, type Slide, type SlideImage, type SlideLayout, type SlideObject } from "@/lib/presentationContent";

export function objectId() {
  return `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** A new slide of a layout, with the empty places PowerPoint would show for it. */
export function starterSlide(layout: SlideLayout): Slide {
  const slide = emptySlide(layout);
  if (layout === "two_column") slide.columns = [{ heading: "", bullets: [] }, { heading: "", bullets: [] }];
  if (layout === "stats") slide.stats = [{ value: "", label: "" }, { value: "", label: "" }, { value: "", label: "" }];
  if (layout === "steps" || layout === "cards") slide.steps = [{ label: "", detail: "" }, { label: "", detail: "" }, { label: "", detail: "" }];
  if (layout === "chart") slide.chart = { type: "bar", title: "", unit: "", labels: ["Item 1", "Item 2", "Item 3"], series: [{ name: "Series 1", values: [4, 6, 3] }], source: "" };
  return slide;
}

/** A text box, shape or picture in the middle of the slide, in the deck's colors. */
export function newObject(kind: SlideObject["kind"], options: { shape?: ObjectShape; image?: SlideImage; accent?: string; ink?: string; font?: FontId } = {}): SlideObject {
  const base: SlideObject = {
    id: objectId(), kind, x: 0, y: 0, w: 4, h: 1, rotate: 0, fill: "", line: "", lineWidth: 1, text: "", font: options.font ?? "arial", size: 18,
    color: options.ink ?? "1F2937", bold: false, italic: false, underline: false, align: "left", valign: "top", bullets: false,
  };
  let object = base;
  if (kind === "shape") {
    const shape = options.shape ?? "rect";
    object = shape === "line"
      ? { ...base, shape, w: 3, h: 0, line: options.accent ?? "4472C4", lineWidth: 2 }
      : { ...base, shape, w: 2.2, h: shape === "arrow" ? 1.2 : 2.2, fill: options.accent ?? "4472C4", color: "FFFFFF", align: "center", valign: "middle" };
  } else if (kind === "image" && options.image) {
    // As large as fits in about half the slide, in the picture's own shape.
    const scale = Math.min(6 / options.image.width, 4.5 / options.image.height);
    object = { ...base, image: options.image, w: round2(options.image.width * scale), h: round2(options.image.height * scale) };
  }
  return { ...object, x: round2((SLIDE_W - object.w) / 2), y: round2((SLIDE_H - Math.max(object.h, 0.05)) / 2) };
}

/** A copy of a slide, its boxes and shapes with new ids. */
export function duplicateSlide(slide: Slide): Slide {
  const copy = structuredClone(slide);
  if (copy.objects) copy.objects = copy.objects.map((item) => ({ ...item, id: objectId() }));
  return copy;
}

/** Copies of objects, a little down and to the right of where they were (pasting, duplicating). */
export function copyObjects(objects: SlideObject[], offset = 0.25): SlideObject[] {
  return objects.map((item) => ({ ...structuredClone(item), id: objectId(), x: round2(item.x + offset), y: round2(item.y + offset) }));
}

/** An item moved within a list, from one place to another. */
export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= items.length) return items;
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item);
  return next;
}

/** Bring to front, send to back, or one step either way (the list's order is the stacking order). */
export function arrange(objects: SlideObject[], ids: string[], how: "front" | "back" | "forward" | "backward"): SlideObject[] {
  const chosen = new Set(ids);
  if (how === "front") return [...objects.filter((item) => !chosen.has(item.id)), ...objects.filter((item) => chosen.has(item.id))];
  if (how === "back") return [...objects.filter((item) => chosen.has(item.id)), ...objects.filter((item) => !chosen.has(item.id))];
  const next = [...objects];
  const order = how === "forward" ? [...next.keys()].reverse() : [...next.keys()];
  for (const at of order) {
    if (!chosen.has(next[at].id)) continue;
    const to = how === "forward" ? at + 1 : at - 1;
    if (to < 0 || to >= next.length || chosen.has(next[to].id)) continue;
    [next[at], next[to]] = [next[to], next[at]];
  }
  return next;
}

/** Objects lined up on the slide: on its left, centre or right edge, its top, middle or bottom. */
export function alignOnSlide(objects: SlideObject[], ids: string[], how: "left" | "center" | "right" | "top" | "middle" | "bottom"): SlideObject[] {
  const chosen = new Set(ids);
  return objects.map((item) => {
    if (!chosen.has(item.id)) return item;
    switch (how) {
      case "left": return { ...item, x: 0 };
      case "center": return { ...item, x: round2((SLIDE_W - item.w) / 2) };
      case "right": return { ...item, x: round2(SLIDE_W - item.w) };
      case "top": return { ...item, y: 0 };
      case "middle": return { ...item, y: round2((SLIDE_H - item.h) / 2) };
      case "bottom": return { ...item, y: round2(SLIDE_H - item.h) };
    }
  });
}

/** Every piece of text on a slide that find and replace looks through, with how to put it back. */
function slideTexts(slide: Slide): Array<{ get: () => string; set: (next: Slide, value: string) => void }> {
  const texts: Array<{ get: () => string; set: (next: Slide, value: string) => void }> = [
    { get: () => slide.title, set: (next, value) => { next.title = value; } },
    { get: () => slide.subtitle, set: (next, value) => { next.subtitle = value; } },
    { get: () => slide.quote, set: (next, value) => { next.quote = value; } },
    { get: () => slide.attribution, set: (next, value) => { next.attribution = value; } },
    { get: () => slide.notes, set: (next, value) => { next.notes = value; } },
  ];
  slide.bullets.forEach((_, at) => texts.push({ get: () => slide.bullets[at], set: (next, value) => { next.bullets[at] = value; } }));
  slide.columns.forEach((column, at) => {
    texts.push({ get: () => column.heading, set: (next, value) => { next.columns[at].heading = value; } });
    column.bullets.forEach((_, index) => texts.push({ get: () => column.bullets[index], set: (next, value) => { next.columns[at].bullets[index] = value; } }));
  });
  slide.stats.forEach((item, at) => {
    texts.push({ get: () => item.value, set: (next, value) => { next.stats[at].value = value; } });
    texts.push({ get: () => item.label, set: (next, value) => { next.stats[at].label = value; } });
  });
  slide.steps.forEach((item, at) => {
    texts.push({ get: () => item.label, set: (next, value) => { next.steps[at].label = value; } });
    texts.push({ get: () => item.detail, set: (next, value) => { next.steps[at].detail = value; } });
  });
  (slide.objects ?? []).forEach((item, at) => texts.push({ get: () => item.text, set: (next, value) => { next.objects![at].text = value; } }));
  return texts;
}

function finder(find: string, matchCase: boolean) {
  return new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), matchCase ? "g" : "gi");
}

/** Where a word or phrase appears: the slide numbers (from 0) and how many times in all. */
export function findInDeck(presentation: Presentation, find: string, matchCase = false) {
  if (!find) return { slides: [] as number[], count: 0 };
  const pattern = finder(find, matchCase);
  const slides: number[] = [];
  let count = 0;
  presentation.slides.forEach((slide, at) => {
    const found = slideTexts(slide).reduce((sum, text) => sum + (text.get().match(pattern)?.length ?? 0), 0);
    if (found) slides.push(at);
    count += found;
  });
  return { slides, count };
}

/** Every match replaced, on every slide (notes and text boxes included). Returns the new deck and how many changed. */
export function replaceInDeck(presentation: Presentation, find: string, replace: string, matchCase = false): { presentation: Presentation; count: number } {
  if (!find) return { presentation, count: 0 };
  const pattern = finder(find, matchCase);
  let count = 0;
  const slides = presentation.slides.map((slide) => {
    const next = structuredClone(slide);
    for (const text of slideTexts(slide)) {
      const value = text.get();
      const found = value.match(pattern)?.length ?? 0;
      if (!found) continue;
      count += found;
      text.set(next, value.replace(pattern, () => replace));
    }
    return next;
  });
  return { presentation: count ? { ...presentation, slides } : presentation, count };
}
