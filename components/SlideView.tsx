import type { ReactNode } from "react";
import { StaticObjects } from "@/components/SlideObjects";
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
    textDecoration: para.underline ? "underline" : "none",
    marginBottom: last ? 0 : pt(gap),
    ...(para.bullet ? { paddingLeft: pt(para.size * 1.1), textIndent: `-${pt(para.size * 1.1)}` } : {}),
  } as const;
}

/**
 * One slide, drawn from the same layout as the PowerPoint file. Fills the width it is given.
 * `theme` is a preset or the deck's style (deckStyle). With `onEdit`, its text can be typed into
 * where it stands (each box saves when you leave it, and empty ones say "Click to add..."); with
 * `onPicture`, its picture opens the picture tools. `objects`: the user's own boxes, shapes and
 * pictures are drawn on top (false when the editor draws them itself, as `children`).
 */
export default function SlideView({ slide, theme, index, thumbnail = false, onEdit, onPicture, onFocusField, objects = true, children }: {
  slide: Slide;
  theme: ThemeId | DeckStyle;
  index: number;
  thumbnail?: boolean;
  onEdit?: (field: string, value: string) => void;
  onPicture?: () => void;
  /** Which of the slide's own text the cursor is in ("title" or "body"), for the formatting tools. */
  onFocusField?: (group: "title" | "body") => void;
  objects?: boolean;
  children?: ReactNode;
}) {
  const editable = Boolean(onEdit) && !thumbnail;
  const { background, elements, objects: drawn } = slideElements(slide, theme, index, { prompts: editable });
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
        if (editable && element.edit) return <EditableText key={`${at}:${element.edit.field}:${JSON.stringify(element.edit.raw)}:${element.prompt ? "p" : ""}`} element={element} box={box} onEdit={onEdit!} onFocus={onFocusField} />;
        // Prompts are only for editing.
        if (element.prompt) return null;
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
      {objects ? <StaticObjects objects={drawn} decorative={thumbnail} /> : null}
      {children}
    </div>
  );
}

type TextElement = Extract<SlideElement, { kind: "text" }>;

/**
 * A text box you can type into, like a slide in PowerPoint. It shows the field as typed (capital
 * headings stay capitals through CSS), keeps one line per paragraph for lists, and hands the
 * text back when you leave it. The slide remounts it after each change (by its key), so the
 * browser's own edits never pile up under React. An empty field shows a grey prompt that clears
 * when you click into it.
 */
function EditableText({ element, box, onEdit, onFocus }: { element: TextElement; box: Record<string, string>; onEdit: (field: string, value: string) => void; onFocus?: (group: "title" | "body") => void }) {
  const edit = element.edit!;
  const list = Array.isArray(edit.raw);
  const lines = element.prompt ? [element.paras[0].text] : list ? (edit.raw as string[]) : [edit.raw as string];
  const style = element.paras[0];
  const original = element.prompt ? "" : lines.join("\n");
  const label = edit.field.startsWith("title") ? "Slide title" : edit.field.replace(/\./g, " ").replace(/\b\d+\b/, (n) => String(Number(n) + 1));
  return (
    <div
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline={list}
      aria-label={`Edit ${label}`}
      data-placeholder-field={edit.field}
      spellCheck
      onFocus={(event) => {
        onFocus?.(edit.field === "title" ? "title" : "body");
        // A prompt clears for typing, in the field's own color.
        if (element.prompt) {
          event.currentTarget.innerText = "";
          event.currentTarget.style.opacity = "1";
        }
      }}
      onBlur={(event) => {
        const text = (event.currentTarget.innerText ?? "").replace(/\u00a0/g, " ");
        const next = list ? text : text.replace(/\s*\n\s*/g, " ");
        if (next.trim() !== original.trim()) onEdit(edit.field, next);
        else if (element.prompt) {
          event.currentTarget.innerText = element.paras[0].text;
          event.currentTarget.style.opacity = "";
        }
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
      className={`absolute flex cursor-text flex-col rounded-[2px] outline-none ring-teal-400/70 hover:ring-1 focus:ring-2 ${element.prompt ? "opacity-50 outline-1 outline-dashed outline-offset-2 outline-slate-400/60" : ""}`}
      style={{ ...box, justifyContent: element.valign === "middle" ? "center" : "flex-start", textAlign: element.align, textTransform: edit.upper ? "uppercase" : undefined }}
    >
      {lines.map((line, at) => {
        const para = element.paras[at] ?? style;
        const bullet = para.bullet && !element.prompt;
        return (
          <p
            key={at}
            // The bullet is drawn by CSS, so the typed text holds only the words.
            className={`[overflow-wrap:anywhere] ${bullet ? "before:inline-block before:w-[var(--bullet-w)] before:content-['•'] before:[text-indent:0]" : ""}`}
            style={{ ...paraStyle({ ...para, text: line }, at === lines.length - 1, element.gap), ...(bullet ? { ["--bullet-w" as string]: pt(para.size * 1.1) } : {}) }}
          >
            {line}
          </p>
        );
      })}
    </div>
  );
}
