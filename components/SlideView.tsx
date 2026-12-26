import { chartSvg } from "@/lib/charts";
import { FONTS, slideElements, SLIDE_H, SLIDE_W, type DeckStyle, type Slide, type ThemeId } from "@/lib/presentationContent";

const pct = (value: number, of: number) => `${(value / of) * 100}%`;
/** Points to a share of the slide's width, so text scales with it at any size. */
const pt = (points: number) => `${(points / 72 / SLIDE_W) * 100}cqw`;

/** One slide, drawn from the same layout as the PowerPoint file. Fills the width it is given. `theme` is a preset or the deck's style (deckStyle). */
export default function SlideView({ slide, theme, index, thumbnail = false }: { slide: Slide; theme: ThemeId | DeckStyle; index: number; thumbnail?: boolean }) {
  const { background, elements } = slideElements(slide, theme, index);
  return (
    <div
      {...(thumbnail ? { "aria-hidden": true } : { role: "group", "aria-label": `Slide ${index + 1}: ${slide.title || "Untitled"}` })}
      className="relative w-full overflow-hidden"
      style={{ aspectRatio: `${SLIDE_W} / ${SLIDE_H}`, containerType: "inline-size", background: `#${background}`, fontFamily: "Arial, Helvetica, sans-serif" }}
    >
      {elements.map((element, at) => {
        const box = { left: pct(element.x, SLIDE_W), top: pct(element.y, SLIDE_H), width: pct(element.w, SLIDE_W), height: pct(element.h, SLIDE_H) };
        if (element.kind === "shape") {
          return <div key={at} className="absolute" style={{ ...box, background: `#${element.fill}`, opacity: element.opacity, borderRadius: element.shape === "circle" ? "50%" : element.shape === "round" ? pt(0.16 * 72) : 0 }} />;
        }
        if (element.kind === "chart") {
          // Drawn in points, so its text keeps the same size relative to the slide as in PowerPoint.
          const svg = chartSvg(element.chart, { width: element.w * 72, height: element.h * 72, font: 20, dark: element.dark, surface: `#${element.surface}`, ink: `#${element.ink}`, muted: `#${element.muted}` });
          return <div key={at} className="absolute [&_svg]:h-full [&_svg]:w-full" style={box} {...(thumbnail ? { "aria-hidden": true } : {})} dangerouslySetInnerHTML={{ __html: svg }} />;
        }
        if (element.kind === "image") {
          // eslint-disable-next-line @next/next/no-img-element -- a user upload on another host, scaled with the slide
          return <img key={at} src={element.src} alt={thumbnail ? "" : element.alt} loading="lazy" className={`absolute ${element.fit === "cover" ? "object-cover" : "object-contain"}`} style={box} />;
        }
        return (
          <div key={at} className="absolute flex flex-col" style={{ ...box, justifyContent: element.valign === "middle" ? "center" : "flex-start", textAlign: element.align }}>
            {element.paras.map((para, index) => (
              <p
                key={index}
                className="[overflow-wrap:anywhere]"
                style={{
                  fontSize: pt(para.size),
                  fontFamily: FONTS[para.font].css,
                  lineHeight: 1.17,
                  color: `#${para.color}`,
                  fontWeight: para.bold ? 700 : 400,
                  fontStyle: para.italic ? "italic" : "normal",
                  marginBottom: index < element.paras.length - 1 ? pt(element.gap) : 0,
                  ...(para.bullet ? { paddingLeft: pt(para.size * 1.1), textIndent: `-${pt(para.size * 1.1)}` } : {}),
                }}
              >
                {para.bullet ? <span aria-hidden="true" style={{ display: "inline-block", width: pt(para.size * 1.1), textIndent: 0 }}>•</span> : null}
                {para.text}
              </p>
            ))}
          </div>
        );
      })}
    </div>
  );
}
