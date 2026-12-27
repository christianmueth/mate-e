import type { CSSProperties } from "react";
import { FONTS, SLIDE_H, SLIDE_W, type SlideObject } from "@/lib/presentationContent";

/** Inches to a share of the slide; points to a share of its width (text scales with the slide). */
export const pct = (value: number, of: number) => `${(value / of) * 100}%`;
export const pt = (points: number) => `${(points / 72 / SLIDE_W) * 100}cqw`;

const POLYGONS: Partial<Record<NonNullable<SlideObject["shape"]>, string>> = {
  triangle: "50,0 100,100 0,100",
  diamond: "50,0 100,50 50,100 0,50",
  arrow: "0,28 62,28 62,0 100,50 62,100 62,72 0,72",
  star: Array.from({ length: 10 }, (_, at) => {
    const angle = (Math.PI / 5) * at - Math.PI / 2;
    const radius = at % 2 ? 19 : 50;
    return `${(50 + radius * Math.cos(angle)).toFixed(1)},${(52 + radius * Math.sin(angle)).toFixed(1)}`;
  }).join(" "),
};

/** Where an object sits on the slide (with its turn), as CSS. A line is as thick as its stroke. */
export function objectBox(item: SlideObject): CSSProperties {
  const line = item.kind === "shape" && item.shape === "line";
  return {
    position: "absolute",
    left: pct(item.x, SLIDE_W),
    top: line ? `calc(${pct(item.y, SLIDE_H)} - ${pt(Math.max(item.lineWidth, 0.75) / 2)})` : pct(item.y, SLIDE_H),
    width: pct(item.w, SLIDE_W),
    height: line ? pt(Math.max(item.lineWidth, 0.75)) : pct(item.h, SLIDE_H),
    transform: item.rotate ? `rotate(${item.rotate}deg)` : undefined,
  };
}

/** An object's text, laid out as in PowerPoint (one paragraph per line). */
export function objectTextStyle(item: SlideObject): CSSProperties {
  return {
    display: "flex",
    flexDirection: "column",
    justifyContent: item.valign === "middle" ? "center" : item.valign === "bottom" ? "flex-end" : "flex-start",
    textAlign: item.align,
    padding: item.kind === "text" ? pt(4) : pt(6),
    fontFamily: FONTS[item.font].css,
    fontSize: pt(item.size),
    lineHeight: 1.2,
    color: `#${item.color}`,
    fontWeight: item.bold ? 700 : 400,
    fontStyle: item.italic ? "italic" : "normal",
    textDecoration: item.underline ? "underline" : "none",
    overflowWrap: "anywhere",
  };
}

/** What an object looks like inside its box: the shape or picture, and its text over it. */
export function ObjectBody({ item, hideText = false }: { item: SlideObject; hideText?: boolean }) {
  if (item.kind === "image" && item.image) {
    // eslint-disable-next-line @next/next/no-img-element -- a user upload on another host, scaled with the slide
    return <img src={item.image.url} alt={item.image.alt} draggable={false} className="pointer-events-none block h-full w-full select-none object-fill" />;
  }
  if (item.kind === "shape" && item.shape === "line") return <div className="h-full w-full" style={{ background: `#${item.line || "000000"}` }} />;
  const stroke = item.line && item.lineWidth > 0 ? `#${item.line}` : "";
  const polygon = item.kind === "shape" ? POLYGONS[item.shape ?? "rect"] : undefined;
  const boxStyle: CSSProperties = polygon ? {} : {
    background: item.fill ? `#${item.fill}` : "transparent",
    border: stroke ? `${pt(item.lineWidth)} solid ${stroke}` : undefined,
    borderRadius: item.shape === "ellipse" ? "50%" : item.shape === "round" ? `${((Math.min(item.w, item.h) * 0.16) / SLIDE_W) * 100}cqw` : 0,
  };
  return (
    <div className="relative h-full w-full" style={boxStyle}>
      {polygon ? (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          <polygon points={polygon} fill={item.fill ? `#${item.fill}` : "none"} stroke={stroke || "none"} strokeWidth={stroke ? item.lineWidth : 0} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
      ) : null}
      {!hideText && item.text ? <ObjectText item={item} /> : null}
    </div>
  );
}

export function ObjectText({ item }: { item: SlideObject }) {
  const lines = item.text.split("\n");
  return (
    <div className="absolute inset-0" style={objectTextStyle(item)}>
      {lines.map((text, at) => (
        <p key={at} style={item.bullets && text.trim() ? { paddingLeft: pt(item.size * 1.1), textIndent: `-${pt(item.size * 1.1)}` } : undefined}>
          {item.bullets && text.trim() ? <span aria-hidden="true" style={{ display: "inline-block", width: pt(item.size * 1.1), textIndent: 0 }}>•</span> : null}
          {text || "\u00a0"}
        </p>
      ))}
    </div>
  );
}

/** The user's objects, drawn as they stand (thumbnails, slideshow, read-only views). */
export function StaticObjects({ objects, decorative = false }: { objects: SlideObject[]; decorative?: boolean }) {
  return (
    <>
      {objects.map((item) => (
        <div key={item.id} style={objectBox(item)} {...(decorative ? { "aria-hidden": true } : {})}>
          <ObjectBody item={item} />
        </div>
      ))}
    </>
  );
}
