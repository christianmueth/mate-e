import { chartSvg } from "@/lib/charts";
import { FONTS, slideElements, SLIDE_H, SLIDE_W, type DeckStyle, type Para, type Slide, type SlideElement, type ThemeId } from "@/lib/presentationContent";

const pct = (value: number, of: number) => `${(value / of) * 100}%`;
/** Points to a share of the slide's width, so text scales with it at any size. */
const pt = (points: number) => `${(points / 72 / SLIDE_W) * 100}cqw`;

function paraStyle(para: Para, last: boolean, gap: number) {
  return {
    fontSize: pt(para.size),
    fontFamily: FONTS[para.font].css,
    lineHeight: 1.17,
    color: `#${para.color}`,
    fontWeight: para.bold ? 700 : 400,
    fontStyle: para.italic ? "italic" : "normal",
    marginBottom: last ? 0 : pt(gap),
    ...(para.bullet ? { paddingLeft: pt(para.size * 1.1), textIndent: `-${pt(para.size * 1.1)}` } : {}),
  } as const;
}

/**
 * One slide, drawn from the same layout as the PowerPoint file. Fills the width it is given.
 * `theme` is a preset or the deck's style (deckStyle). With `onEdit`, its text can be typed into
 * where it stands (each box saves when you leave it); with `onPicture`, its picture opens the
 * picture tools.
 */
export default function SlideView({ slide, theme, index, thumbnail = false, onEdit, onPicture }: {
  slide: Slide;
  theme: ThemeId | DeckStyle;
  index: number;
  thumbnail?: boolean;
  onEdit?: (field: string, value: string) => void;
  onPicture?: () => void;
}) {
  const { background, elements } = slideElements(slide, theme, index);
  const editable = Boolean(onEdit) && !thumbnail;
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
          if (!onPicture || thumbnail) {
            // eslint-disable-next-line @next/next/no-img-element -- a user upload on another host, scaled with the slide
            return <img key={at} src={element.src} alt={thumbnail ? "" : element.alt} loading="lazy" className={`absolute ${element.fit === "cover" ? "object-cover" : "object-contain"}`} style={box} />;
          }
          return (
            <button key={at} type="button" onClick={onPicture} aria-label="Change or remove this picture" className="group absolute block p-0 outline-none focus-visible:ring-4 focus-visible:ring-teal-300" style={box}>
              {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
              <img src={element.src} alt={element.alt} className={`h-full w-full ${element.fit === "cover" ? "object-cover" : "object-contain"}`} />
              <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-slate-950/75 px-2.5 py-1 text-xs font-medium text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">Change picture</span>
            </button>
          );
        }
        if (editable && element.edit) return <EditableText key={`${at}:${element.edit.field}:${JSON.stringify(element.edit.raw)}`} element={element} box={box} onEdit={onEdit!} />;
        return (
          <div key={at} className="absolute flex flex-col" style={{ ...box, justifyContent: element.valign === "middle" ? "center" : "flex-start", textAlign: element.align }}>
            {element.paras.map((para, index) => (
              <p key={index} className="[overflow-wrap:anywhere]" style={paraStyle(para, index === element.paras.length - 1, element.gap)}>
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

type TextElement = Extract<SlideElement, { kind: "text" }>;

/**
 * A text box you can type into, like a slide in PowerPoint. It shows the field as typed (capital
 * headings stay capitals through CSS), keeps one line per paragraph for lists, and hands the
 * text back when you leave it. The slide remounts it after each change (by its key), so the
 * browser's own edits never pile up under React.
 */
function EditableText({ element, box, onEdit }: { element: TextElement; box: Record<string, string>; onEdit: (field: string, value: string) => void }) {
  const edit = element.edit!;
  const list = Array.isArray(edit.raw);
  const lines = list ? (edit.raw as string[]) : [edit.raw as string];
  const style = element.paras[0];
  const original = lines.join("\n");
  const label = edit.field.startsWith("title") ? "Slide title" : edit.field.replace(/\./g, " ").replace(/\b\d+\b/, (n) => String(Number(n) + 1));
  return (
    <div
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline={list}
      aria-label={`Edit ${label}`}
      spellCheck
      onBlur={(event) => {
        const text = (event.currentTarget.innerText ?? "").replace(/\u00a0/g, " ");
        const next = list ? text : text.replace(/\s*\n\s*/g, " ");
        if (next.trim() !== original.trim()) onEdit(edit.field, next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.currentTarget.innerText = original;
          event.currentTarget.blur();
        } else if (event.key === "Enter" && !list) {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      onPaste={(event) => {
        // Plain text only, so no fonts or colors from elsewhere come in.
        event.preventDefault();
        document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
      }}
      className="absolute flex cursor-text flex-col rounded-[2px] outline-none ring-teal-400/70 hover:ring-1 focus:ring-2"
      style={{ ...box, justifyContent: element.valign === "middle" ? "center" : "flex-start", textAlign: element.align, textTransform: edit.upper ? "uppercase" : undefined }}
    >
      {lines.map((line, at) => {
        const para = element.paras[at] ?? style;
        return (
          <p
            key={at}
            // The bullet is drawn by CSS, so the typed text holds only the words.
            className={`[overflow-wrap:anywhere] ${para.bullet ? "before:inline-block before:w-[var(--bullet-w)] before:content-['•'] before:[text-indent:0]" : ""}`}
            style={{ ...paraStyle({ ...para, text: line }, at === lines.length - 1, element.gap), ...(para.bullet ? { ["--bullet-w" as string]: pt(para.size * 1.1) } : {}) }}
          >
            {line}
          </p>
        );
      })}
    </div>
  );
}
