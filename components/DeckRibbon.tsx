"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FONTS, OBJECT_SHAPES, SLIDE_LAYOUTS, type DeckStyle, type FontId, type ObjectShape, type SlideLayout } from "@/lib/presentationContent";

export type RibbonTab = "file" | "home" | "insert" | "design" | "show" | "view";

/** What the formatting tools show and change: the selected boxes and shapes, or the slide's title or other text. */
export type FormatState = {
  target: "objects" | "title" | "body";
  font: FontId | null;
  size: number | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string | null;
  align: "left" | "center" | "right" | null;
  valign: "top" | "middle" | "bottom" | null;
  bullets: boolean | null;
  fill: string | null;
  line: string | null;
  lineWidth: number | null;
};
export type FormatPatch = Partial<{ font: FontId | null; size: number; grow: 1 | -1; bold: boolean; italic: boolean; underline: boolean; color: string | null; align: "left" | "center" | "right"; valign: "top" | "middle" | "bottom"; bullets: boolean; fill: string; line: string; lineWidth: number }>;

export type RibbonApi = {
  theme: DeckStyle;
  // History and clipboard
  canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void;
  canCopy: boolean; canPaste: boolean; cut: () => void; copy: () => void; paste: () => void;
  // Slides
  layout: SlideLayout; hidden: boolean; slideCount: number; maxSlides: number;
  newSlide: (layout: SlideLayout) => void; setLayout: (layout: SlideLayout) => void; duplicateSlide: () => void; deleteSlide: () => void; toggleHidden: () => void; resetSlide: () => void;
  // Text and drawing
  format: FormatState | null; applyFormat: (patch: FormatPatch) => void; clearFormat: () => void;
  hasSelection: boolean; deleteSelection: () => void;
  insertTextBox: () => void; insertShape: (shape: ObjectShape) => void; insertPicture: () => void; slidePicture: () => void; hasSlidePicture: boolean; insertChart: () => void;
  arrange: (how: "front" | "back" | "forward" | "backward") => void; align: (how: "left" | "center" | "right" | "top" | "middle" | "bottom") => void; rotate: (by: number) => void;
  findReplace: () => void;
  // Design
  openLooks: () => void; looksOpen: boolean; background: string | null; setBackground: (color: string | null) => void; backgroundAll: () => void;
  // Slide show
  present: (fromStart: boolean) => void;
  // View
  notesOpen: boolean; toggleNotes: () => void; contentOpen: boolean; toggleContent: () => void; assistantOpen: boolean; toggleAssistant: () => void;
  // File
  download: (kind: "pptx" | "notes") => void; downloading: "pptx" | "notes" | null; copyText: () => void; deleteDeck: () => void; addPictures: () => void; addingPictures: boolean; readOnly: boolean;
};

const STANDARD = ["C00000", "FF0000", "FFC000", "FFFF00", "92D050", "00B050", "00B0F0", "0070C0", "002060", "7030A0"];
const GREYS = ["FFFFFF", "F2F2F2", "D9D9D9", "A6A6A6", "7F7F7F", "404040", "262626", "000000"];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 72, 96];

const btn = "inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-md px-1.5 text-xs font-medium text-slate-800 hover:bg-slate-200/70 disabled:pointer-events-none disabled:opacity-35 aria-pressed:bg-sky-100 aria-pressed:text-sky-900 aria-expanded:bg-slate-200/70";
const big = "inline-flex h-[3.6rem] min-w-[3.4rem] flex-col items-center justify-center gap-0.5 rounded-md px-1.5 text-[11px] font-medium leading-tight text-slate-800 hover:bg-slate-200/70 disabled:pointer-events-none disabled:opacity-35 aria-expanded:bg-slate-200/70";
const select = "h-8 rounded-md border border-slate-300 bg-white px-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 disabled:opacity-40";

function Icon({ d, size = 16 }: { d: string; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}
const I = {
  undo: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  redo: "m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3",
  slide: "M3 5h18v12H3zM8 21h8M12 17v4",
  plus: "M12 5v14M5 12h14",
  copy: "M8 8h12v12H8zM4 16V4h12",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff: "M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a18 18 0 0 1-3.2 3.9M6.6 6.6C3.8 8.4 2 12 2 12s4 7 10 7a9.7 9.7 0 0 0 5.4-1.6",
  layout: "M3 4h18v16H3zM3 9h18M9 9v11",
  text: "M4 6V4h16v2M12 4v16M9 20h6",
  image: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z",
  shapes: "M3 14h7v7H3zM17.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM14 21l3.5-7 3.5 7z",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  alignL: "M4 6h16M4 10h10M4 14h16M4 18h10",
  alignC: "M4 6h16M7 10h10M4 14h16M7 18h10",
  alignR: "M4 6h16M10 10h10M4 14h16M10 18h10",
  bullets: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  front: "M8 8h12v12H8zM4 4h12v4M4 4v12h4",
  back: "M4 4h12v12H4zM20 8v12H8",
  rotate: "M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5",
  play: "M7 4v16l13-8z",
  find: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5",
  palette: "M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.5-1.5 0-1-.8-1.2-.8-2.2 0-.8.7-1.3 1.5-1.3H17a4 4 0 0 0 4-4C21 6.5 17 3 12 3zM7.5 12h.01M9.5 7.5h.01M14.5 7.5h.01",
  download: "M12 3v12M7 10l5 5 5-5M4 21h16",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  notes: "M5 3h14v18H5zM9 8h6M9 12h6M9 16h4",
  panel: "M3 4h18v16H3zM15 4v16",
  reset: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5",
  cut: "M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.1 7.9 20 20M8.1 16.1 20 4",
  paste: "M9 4h6v3H9zM7 5H5v16h14V5h-2",
  grow: "M4 18 9 6l5 12M5.5 14h7M17 9V3M14 6h6",
  shrink: "M4 18 9 6l5 12M5.5 14h7M14 6h6",
  clear: "M4 7V4h16v3M9 20h6M12 4l-3 16M3 3l18 18",
};

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 flex-col border-r border-slate-200 px-2 last:border-r-0">
      <div className="flex min-h-[3.75rem] flex-wrap items-center gap-0.5">{children}</div>
      <p className="pb-0.5 text-center text-[10px] text-slate-500">{label}</p>
    </div>
  );
}

/** A button that opens a small panel below it; any click outside or Esc closes it. */
function Menu({ label, title, children, className = btn, disabled }: { label: ReactNode; title: string; children: (close: () => void) => ReactNode; className?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" title={title} aria-label={title} aria-haspopup="true" aria-expanded={open} disabled={disabled} onClick={() => setOpen((value) => !value)} className={className}>{label}</button>
      {open ? <div role="menu" className="absolute left-0 top-full z-[70] mt-1 min-w-44 rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl">{children(() => setOpen(false))}</div> : null}
    </div>
  );
}

function MenuItem({ onClick, children, disabled }: { onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return <button type="button" role="menuitem" disabled={disabled} onClick={onClick} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-slate-800 hover:bg-slate-100 disabled:opacity-40">{children}</button>;
}

/** The color choices of Office: the deck's own colors, standard ones, greys, and any other. */
function ColorMenu({ title, value, theme, onPick, none, reset, icon, disabled }: { title: string; value: string | null; theme: DeckStyle; onPick: (color: string | null) => void; none?: string; reset?: string; icon: ReactNode; disabled?: boolean }) {
  const themeColors = [...new Set([theme.ink, theme.accent, theme.accent2, theme.muted, theme.dark, theme.bg, theme.surface, theme.onDark])];
  const swatch = (color: string, close: () => void) => (
    <button key={color} type="button" title={`#${color}`} aria-label={`Color #${color}`} onClick={() => { onPick(color); close(); }} className={`h-5 w-5 rounded-sm border ${value === color ? "border-sky-600 ring-2 ring-sky-300" : "border-slate-300"}`} style={{ background: `#${color}` }} />
  );
  return (
    <Menu title={title} disabled={disabled} label={<span className="flex flex-col items-center leading-none">{icon}<span className="mt-0.5 h-1 w-4 rounded-sm border border-slate-300" style={{ background: value ? `#${value}` : "transparent" }} /></span>}>
      {(close) => (
        <div className="grid w-60 gap-2 p-1">
          {reset ? <MenuItem onClick={() => { onPick(null); close(); }}>{reset}</MenuItem> : null}
          {none ? <MenuItem onClick={() => { onPick(""); close(); }}>{none}</MenuItem> : null}
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Deck colors</p>
          <div className="flex flex-wrap gap-1">{themeColors.map((color) => swatch(color, close))}</div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Standard colors</p>
          <div className="flex flex-wrap gap-1">{STANDARD.map((color) => swatch(color, close))}</div>
          <div className="flex flex-wrap gap-1">{GREYS.map((color) => swatch(color, close))}</div>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            More colors
            <input type="color" defaultValue={`#${value || "000000"}`} onChange={(event) => onPick(event.target.value.slice(1).toUpperCase())} className="h-6 w-10 cursor-pointer rounded border border-slate-300" />
          </label>
        </div>
      )}
    </Menu>
  );
}

function LayoutMenu({ title, label, onPick, className, disabled }: { title: string; label: ReactNode; onPick: (layout: SlideLayout) => void; className?: string; disabled?: boolean }) {
  return (
    <Menu title={title} label={label} className={className} disabled={disabled}>
      {(close) => (
        <div className="grid w-72 grid-cols-3 gap-1 p-1">
          {SLIDE_LAYOUTS.map((item) => (
            <button key={item.id} type="button" role="menuitem" onClick={() => { onPick(item.id); close(); }} className="grid gap-1 rounded-md p-1.5 text-center text-[11px] text-slate-700 hover:bg-slate-100">
              <LayoutThumb layout={item.id} />
              {item.label}
            </button>
          ))}
        </div>
      )}
    </Menu>
  );
}

/** A tiny sketch of a layout, as in PowerPoint's layout gallery. */
function LayoutThumb({ layout }: { layout: SlideLayout }) {
  const bar = "rounded-[1px] bg-slate-400";
  const box = "rounded-[1px] border border-dashed border-slate-400";
  const inner: Record<SlideLayout, ReactNode> = {
    title: <><div className={`${bar} mx-auto mt-3 h-1.5 w-3/4`} /><div className="mx-auto mt-1 h-1 w-1/2 rounded-[1px] bg-slate-300" /></>,
    section: <><div className={`${bar} ml-2 mt-4 h-1.5 w-2/3`} /><div className="ml-2 mt-1 h-px w-1/3 bg-slate-300" /></>,
    bullets: <><div className={`${bar} ml-1.5 mt-1.5 h-1 w-2/3`} /><div className={`${box} mx-1.5 mt-1 h-6`} /></>,
    two_column: <><div className={`${bar} ml-1.5 mt-1.5 h-1 w-2/3`} /><div className="mx-1.5 mt-1 flex h-6 gap-1"><div className={`${box} flex-1`} /><div className={`${box} flex-1`} /></div></>,
    stats: <><div className={`${bar} ml-1.5 mt-1.5 h-1 w-2/3`} /><div className="mx-1.5 mt-1.5 flex gap-1">{[0, 1, 2].map((at) => <div key={at} className="h-5 flex-1 rounded-[1px] bg-slate-300" />)}</div></>,
    chart: <><div className={`${bar} ml-1.5 mt-1.5 h-1 w-2/3`} /><div className="mx-2 mt-1.5 flex h-5 items-end gap-1">{[3, 5, 2, 4].map((h, at) => <div key={at} className="flex-1 bg-slate-400" style={{ height: `${h * 4}px` }} />)}</div></>,
    steps: <><div className={`${bar} ml-1.5 mt-1.5 h-1 w-2/3`} /><div className="mx-1.5 mt-2 flex items-center gap-1">{[0, 1, 2].map((at) => <div key={at} className="h-3 flex-1 rounded-full bg-slate-300" />)}</div></>,
    cards: <><div className={`${bar} ml-1.5 mt-1.5 h-1 w-2/3`} /><div className="mx-1.5 mt-1 flex gap-1">{[0, 1, 2].map((at) => <div key={at} className="h-6 flex-1 rounded-[2px] border border-slate-300" />)}</div></>,
    quote: <><div className="ml-2 mt-2 text-[14px] leading-none text-slate-400">“</div><div className="mx-auto h-1 w-2/3 rounded-[1px] bg-slate-300" /></>,
    image: <div className="flex h-full"><div className="m-1 w-1/2 rounded-[1px] bg-slate-300" /><div className={`${bar} mt-3 h-1 w-1/3`} /></div>,
    closing: <><div className={`${bar} mx-auto mt-4 h-1.5 w-1/2`} /></>,
    blank: null,
  };
  return <div aria-hidden="true" className="mx-auto h-10 w-16 overflow-hidden rounded-sm border border-slate-300 bg-white">{inner[layout]}</div>;
}

function ShapeMenu({ onPick, label, className, title = "Shapes" }: { onPick: (shape: ObjectShape) => void; label: ReactNode; className?: string; title?: string }) {
  const draw: Record<ObjectShape, ReactNode> = {
    rect: <rect x="3" y="6" width="18" height="12" />, round: <rect x="3" y="6" width="18" height="12" rx="3" />, ellipse: <ellipse cx="12" cy="12" rx="9" ry="7" />,
    triangle: <path d="M12 4 21 20H3z" />, diamond: <path d="M12 3 21 12 12 21 3 12z" />, arrow: <path d="M3 9h11V5l7 7-7 7v-4H3z" />,
    star: <path d="m12 3 2.6 5.8 6.4.6-4.8 4.3 1.4 6.3L12 16.8 6.4 20l1.4-6.3L3 9.4l6.4-.6z" />, line: <path d="M4 18 20 6" />,
  };
  return (
    <Menu title={title} label={label} className={className}>
      {(close) => (
        <div className="grid w-52 grid-cols-4 gap-1 p-1">
          {OBJECT_SHAPES.map((item) => (
            <button key={item.id} type="button" role="menuitem" title={item.label} aria-label={item.label} onClick={() => { onPick(item.id); close(); }} className="flex h-10 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100">
              <svg viewBox="0 0 24 24" width={24} height={24} fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">{draw[item.id]}</svg>
            </button>
          ))}
        </div>
      )}
    </Menu>
  );
}

/** The ribbon of Office: tabs, and under each its groups of tools. */
export default function DeckRibbon({ tab, setTab, api }: { tab: RibbonTab; setTab: (tab: RibbonTab) => void; api: RibbonApi }) {
  const f = api.format;
  const off = api.readOnly;
  const tabs: Array<[RibbonTab, string]> = [["file", "File"], ["home", "Home"], ["insert", "Insert"], ["design", "Design"], ["show", "Slide Show"], ["view", "View"]];
  const targetLabel = !f ? "Select a text box, shape or the slide's text to format it" : f.target === "objects" ? "Formatting the selection" : f.target === "title" ? "Formatting this slide's title" : "Formatting this slide's text";
  return (
    <div className="border-b border-slate-200 bg-white">
      <div role="tablist" aria-label="Ribbon" className="flex gap-0.5 overflow-x-auto px-2 pt-1">
        {tabs.map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`shrink-0 rounded-t-md px-3 py-1.5 text-xs font-medium ${tab === id ? "border-b-2 border-sky-600 text-sky-800" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}>{name}</button>
        ))}
      </div>
      <div role="tabpanel" aria-label={tabs.find(([id]) => id === tab)?.[1]} className="flex items-stretch overflow-x-auto bg-slate-50/80 px-1 py-1">
        {tab === "file" ? (
          <>
            <Group label="Download">
              <button type="button" className={big} onClick={() => api.download("pptx")} disabled={api.downloading === "pptx"}><Icon d={I.download} size={20} />{api.downloading === "pptx" ? "Preparing…" : "PowerPoint"}</button>
              <button type="button" className={big} onClick={() => api.download("notes")} disabled={api.downloading === "notes"}><Icon d={I.notes} size={20} />{api.downloading === "notes" ? "Preparing…" : "Speaker notes"}</button>
            </Group>
            <Group label="Share">
              <button type="button" className={big} onClick={api.copyText}><Icon d={I.copy} size={20} />Copy all text</button>
            </Group>
            <Group label="Mate-E">
              <button type="button" className={big} onClick={api.addPictures} disabled={api.addingPictures || off}><Icon d={I.sparkle} size={20} />{api.addingPictures ? "Adding…" : "Add pictures"}</button>
            </Group>
            <Group label="Presentation">
              <Link href="/capture?make=presentation" className={big}><Icon d={I.plus} size={20} />New / open</Link>
              <button type="button" className={`${big} text-rose-700`} onClick={api.deleteDeck}><Icon d={I.trash} size={20} />Delete</button>
            </Group>
          </>
        ) : null}
        {tab === "home" ? (
          <>
            <Group label="Clipboard">
              <button type="button" className={big} onClick={api.paste} disabled={!api.canPaste || off} title="Paste (Ctrl+V)"><Icon d={I.paste} size={20} />Paste</button>
              <div className="flex flex-col">
                <button type="button" className={btn} onClick={api.cut} disabled={!api.canCopy || off} title="Cut (Ctrl+X)" aria-label="Cut"><Icon d={I.cut} />Cut</button>
                <button type="button" className={btn} onClick={api.copy} disabled={!api.canCopy} title="Copy (Ctrl+C)" aria-label="Copy"><Icon d={I.copy} />Copy</button>
              </div>
            </Group>
            <Group label="Slides">
              <LayoutMenu title="New slide (Ctrl+M)" label={<><Icon d={I.slide} size={20} />New slide ▾</>} className={big} onPick={api.newSlide} disabled={off || api.slideCount >= api.maxSlides} />
              <div className="flex flex-col">
                <LayoutMenu title="Layout" label={<><Icon d={I.layout} />Layout ▾</>} onPick={api.setLayout} disabled={off} />
                <button type="button" className={btn} onClick={api.resetSlide} disabled={off} title="Reset the slide's formatting and background"><Icon d={I.reset} />Reset</button>
              </div>
              <div className="flex flex-col">
                <button type="button" className={btn} onClick={api.duplicateSlide} disabled={off || api.slideCount >= api.maxSlides} title="Duplicate slide (Ctrl+D)"><Icon d={I.copy} />Duplicate</button>
                <button type="button" className={btn} onClick={api.deleteSlide} disabled={off || api.slideCount <= 1} title="Delete slide"><Icon d={I.trash} />Delete</button>
              </div>
            </Group>
            <FontGroup api={api} />
            <ParagraphGroup api={api} />
            <Group label="Drawing">
              <ShapeMenu onPick={api.insertShape} className={big} label={<><Icon d={I.shapes} size={20} />Shapes ▾</>} />
              <div className="flex flex-col">
                <div className="flex">
                  <ColorMenu title="Shape fill" icon={<Icon d={I.palette} />} value={f?.fill ?? null} theme={api.theme} none="No fill" onPick={(color) => api.applyFormat({ fill: color ?? "" })} disabled={off || f?.target !== "objects" || f.fill === null} />
                  <ColorMenu title="Shape outline" icon={<Icon d="M4 4h16v16H4z" />} value={f?.line ?? null} theme={api.theme} none="No outline" onPick={(color) => api.applyFormat({ line: color ?? "" })} disabled={off || f?.target !== "objects" || f.line === null} />
                  <select aria-label="Outline weight" title="Outline weight" className={select} disabled={off || f?.target !== "objects" || f.lineWidth === null} value={f?.lineWidth ?? ""} onChange={(event) => api.applyFormat({ lineWidth: Number(event.target.value) })}>
                    {f?.lineWidth === null || f?.lineWidth === undefined ? <option value="">Weight</option> : null}
                    {[0.5, 0.75, 1, 1.5, 2.25, 3, 4.5, 6].map((width) => <option key={width} value={width}>{width} pt</option>)}
                  </select>
                </div>
                <ArrangeMenu api={api} />
              </div>
            </Group>
            <Group label="Editing">
              <button type="button" className={big} onClick={api.findReplace}><Icon d={I.find} size={20} />Find & replace</button>
            </Group>
          </>
        ) : null}
        {tab === "insert" ? (
          <>
            <Group label="Slides">
              <LayoutMenu title="New slide" label={<><Icon d={I.slide} size={20} />New slide ▾</>} className={big} onPick={api.newSlide} disabled={off || api.slideCount >= api.maxSlides} />
            </Group>
            <Group label="Images">
              <button type="button" className={big} onClick={api.insertPicture} disabled={off}><Icon d={I.image} size={20} />Picture</button>
              <button type="button" className={big} onClick={api.slidePicture} disabled={off}><Icon d={I.layout} size={20} />{api.hasSlidePicture ? "Slide picture" : "Picture layout"}</button>
            </Group>
            <Group label="Illustrations">
              <ShapeMenu onPick={api.insertShape} className={big} label={<><Icon d={I.shapes} size={20} />Shapes ▾</>} />
              <button type="button" className={big} onClick={api.insertChart} disabled={off}><Icon d={I.chart} size={20} />Chart</button>
            </Group>
            <Group label="Text">
              <button type="button" className={big} onClick={api.insertTextBox} disabled={off}><Icon d={I.text} size={20} />Text box</button>
            </Group>
          </>
        ) : null}
        {tab === "design" ? (
          <>
            <Group label="Themes">
              <button type="button" className={big} aria-expanded={api.looksOpen} onClick={api.openLooks} disabled={off}><Icon d={I.palette} size={20} />Looks ▾</button>
            </Group>
            <Group label="Background">
              <ColorMenu title="Slide background" icon={<span className="text-[11px] font-medium">Background</span>} value={api.background} theme={api.theme} reset="Use the look's background" onPick={api.setBackground} disabled={off} />
              <button type="button" className={btn} onClick={api.backgroundAll} disabled={off} title="Give every slide this slide's background">Apply to all</button>
            </Group>
          </>
        ) : null}
        {tab === "show" ? (
          <>
            <Group label="Start slide show">
              <button type="button" className={big} onClick={() => api.present(true)} title="From beginning (F5)"><Icon d={I.play} size={20} />From beginning</button>
              <button type="button" className={big} onClick={() => api.present(false)} title="From current slide (Shift+F5)"><Icon d={I.play} size={20} />From current</button>
            </Group>
            <Group label="Set up">
              <button type="button" className={big} aria-pressed={api.hidden} onClick={api.toggleHidden} disabled={off}><Icon d={api.hidden ? I.eye : I.eyeOff} size={20} />{api.hidden ? "Unhide slide" : "Hide slide"}</button>
            </Group>
          </>
        ) : null}
        {tab === "view" ? (
          <Group label="Show">
            <button type="button" className={big} aria-pressed={api.notesOpen} onClick={api.toggleNotes}><Icon d={I.notes} size={20} />Notes</button>
            <button type="button" className={big} aria-pressed={api.contentOpen} onClick={api.toggleContent}><Icon d={I.panel} size={20} />Slide content</button>
            <button type="button" className={big} aria-pressed={api.assistantOpen} onClick={api.toggleAssistant}><Icon d={I.sparkle} size={20} />Mate-E</button>
          </Group>
        ) : null}
      </div>
      {tab === "home" ? <p className="sr-only" aria-live="polite">{targetLabel}</p> : null}
    </div>
  );
}

function FontGroup({ api }: { api: RibbonApi }) {
  const f = api.format;
  const off = api.readOnly || !f;
  return (
    <Group label="Font">
      <div className="flex flex-col gap-0.5">
        <div className="flex gap-0.5">
          <select aria-label="Font" title="Font" className={`${select} w-32`} disabled={off} value={f?.font ?? ""} onChange={(event) => api.applyFormat({ font: (event.target.value || null) as FontId | null })}>
            {f?.target !== "objects" ? <option value="">Theme font</option> : null}
            {(Object.keys(FONTS) as FontId[]).map((id) => <option key={id} value={id} style={{ fontFamily: FONTS[id].css }}>{FONTS[id].label}</option>)}
          </select>
          {f?.target === "objects" ? (
            <select aria-label="Font size" title="Font size" className={`${select} w-16`} disabled={off} value={f.size ?? ""} onChange={(event) => api.applyFormat({ size: Number(event.target.value) })}>
              {f.size === null ? <option value="">–</option> : null}
              {[...new Set([...SIZES, ...(f.size ? [f.size] : [])])].sort((a, b) => a - b).map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          ) : null}
          <button type="button" className={btn} disabled={off} onClick={() => api.applyFormat({ grow: 1 })} title="Increase font size" aria-label="Increase font size"><Icon d={I.grow} /></button>
          <button type="button" className={btn} disabled={off} onClick={() => api.applyFormat({ grow: -1 })} title="Decrease font size" aria-label="Decrease font size"><Icon d={I.shrink} /></button>
        </div>
        <div className="flex items-center gap-0.5">
          <button type="button" className={`${btn} font-bold`} disabled={off} aria-pressed={Boolean(f?.bold)} onClick={() => api.applyFormat({ bold: !f?.bold })} title="Bold (Ctrl+B)" aria-label="Bold">B</button>
          <button type="button" className={`${btn} italic`} disabled={off} aria-pressed={Boolean(f?.italic)} onClick={() => api.applyFormat({ italic: !f?.italic })} title="Italic (Ctrl+I)" aria-label="Italic">I</button>
          <button type="button" className={`${btn} underline`} disabled={off} aria-pressed={Boolean(f?.underline)} onClick={() => api.applyFormat({ underline: !f?.underline })} title="Underline (Ctrl+U)" aria-label="Underline">U</button>
          <ColorMenu title="Font color" icon={<span className="text-sm font-semibold leading-none">A</span>} value={f?.color ?? null} theme={api.theme} reset={f?.target !== "objects" ? "Automatic (the look's color)" : undefined} onPick={(color) => api.applyFormat({ color })} disabled={off} />
          <button type="button" className={btn} disabled={off} onClick={api.clearFormat} title="Clear formatting" aria-label="Clear formatting"><Icon d={I.clear} /></button>
        </div>
      </div>
    </Group>
  );
}

function ParagraphGroup({ api }: { api: RibbonApi }) {
  const f = api.format;
  const off = api.readOnly || !f;
  const objects = f?.target === "objects";
  return (
    <Group label="Paragraph">
      <div className="flex flex-col gap-0.5">
        <div className="flex gap-0.5">
          <button type="button" className={btn} disabled={off || !objects} aria-pressed={Boolean(f?.bullets)} onClick={() => api.applyFormat({ bullets: !f?.bullets })} title="Bullets" aria-label="Bullets"><Icon d={I.bullets} /></button>
          {(["top", "middle", "bottom"] as const).map((valign) => (
            <button key={valign} type="button" className={btn} disabled={off || !objects} aria-pressed={f?.valign === valign} onClick={() => api.applyFormat({ valign })} title={`Align text ${valign}`} aria-label={`Align text ${valign}`}>
              <Icon d={valign === "top" ? "M4 4h16M8 8h8M8 12h8" : valign === "middle" ? "M8 8h8M4 12h16M8 16h8" : "M8 12h8M8 16h8M4 20h16"} />
            </button>
          ))}
        </div>
        <div className="flex gap-0.5">
          {(["left", "center", "right"] as const).map((align) => (
            <button key={align} type="button" className={btn} disabled={off} aria-pressed={f?.align === align} onClick={() => api.applyFormat({ align })} title={`Align ${align}`} aria-label={`Align ${align}`}>
              <Icon d={align === "left" ? I.alignL : align === "center" ? I.alignC : I.alignR} />
            </button>
          ))}
        </div>
      </div>
    </Group>
  );
}

function ArrangeMenu({ api }: { api: RibbonApi }) {
  return (
    <Menu title="Arrange" label={<><Icon d={I.front} />Arrange ▾</>} disabled={api.readOnly || !api.hasSelection}>
      {(close) => (
        <div className="grid gap-0.5">
          <p className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Order</p>
          <MenuItem onClick={() => { api.arrange("front"); close(); }}><Icon d={I.front} />Bring to front</MenuItem>
          <MenuItem onClick={() => { api.arrange("forward"); close(); }}><Icon d={I.front} />Bring forward</MenuItem>
          <MenuItem onClick={() => { api.arrange("backward"); close(); }}><Icon d={I.back} />Send backward</MenuItem>
          <MenuItem onClick={() => { api.arrange("back"); close(); }}><Icon d={I.back} />Send to back</MenuItem>
          <p className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Align on the slide</p>
          <div className="grid grid-cols-3 gap-0.5">
            {(["left", "center", "right", "top", "middle", "bottom"] as const).map((how) => <MenuItem key={how} onClick={() => { api.align(how); close(); }}>{how[0].toUpperCase() + how.slice(1)}</MenuItem>)}
          </div>
          <p className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Rotate</p>
          <div className="grid grid-cols-2 gap-0.5">
            <MenuItem onClick={() => { api.rotate(90); close(); }}><Icon d={I.rotate} />Right 90°</MenuItem>
            <MenuItem onClick={() => { api.rotate(-90); close(); }}><Icon d={I.undo} />Left 90°</MenuItem>
          </div>
          <MenuItem onClick={() => { api.deleteSelection(); close(); }}><Icon d={I.trash} />Delete</MenuItem>
        </div>
      )}
    </Menu>
  );
}
