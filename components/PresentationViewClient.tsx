"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { toast } from "sonner";
import { LogoMark } from "@/components/AnimatedLogo";
import { confirmDialog } from "@/components/AppDialog";
import CaptureAssistant, { type CapturePreview } from "@/components/CaptureAssistant";
import DeckSwitcher from "@/components/DeckSwitcher";
import DeckRibbon, { type FormatPatch, type FormatState, type RibbonApi, type RibbonTab } from "@/components/DeckRibbon";
import LookPicker from "@/components/LookPicker";
import PicturePanel from "@/components/PicturePanel";
import SlideCanvas from "@/components/SlideCanvas";
import SlideEditor from "@/components/SlideEditor";
import SlideShow from "@/components/SlideShow";
import SlideView from "@/components/SlideView";
import { alignOnSlide, arrange, copyObjects, duplicateSlide, findInDeck, moveItem, newObject, replaceInDeck, starterSlide } from "@/lib/deckEditing";
import { applyTextEdit, changeLayout, deckStyle, MAX_SLIDES, parsePresentation, pictureFits, presentationText, SLIDE_H, SLIDE_W, type DeckStyle, type ObjectShape, type Presentation, type Slide, type SlideImage, type SlideLayout, type SlideObject, type TextFormat, type ThemeId } from "@/lib/presentationContent";
import { presentationHref } from "@/lib/routes";

type Item = { id: string; slug: string; title: string; source: string | null; createdAt: string; presentation: Presentation };
type Doc = { title: string; presentation: Presentation };
const ASSISTANT_KEY = "mate-e:deck-assistant";
type History = { doc: Doc; past: Doc[]; future: Doc[]; mergeKey: string | null; mergeAt: number };
type HistoryAction =
  | { type: "change"; update: (doc: Doc) => Doc; merge?: string; now: number }
  | { type: "undo" }
  | { type: "redo" }
  /** A whole new version from elsewhere (Mate-E's edit, added pictures): it can be undone. */
  | { type: "replace"; doc: Doc };

const MAX_UNDO = 100;
const FONT_STEPS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 72, 96, 120];

/** Undo and redo, as in PowerPoint. Quick runs of typing in one place (`merge`) are one step. */
function history(state: History, action: HistoryAction): History {
  switch (action.type) {
    case "change": {
      const doc = action.update(state.doc);
      if (doc === state.doc) return state;
      const merging = action.merge && action.merge === state.mergeKey && action.now - state.mergeAt < 1500;
      return { doc, past: merging ? state.past : [...state.past, state.doc].slice(-MAX_UNDO), future: [], mergeKey: action.merge ?? null, mergeAt: action.now };
    }
    case "undo": {
      const previous = state.past.at(-1);
      return previous ? { doc: previous, past: state.past.slice(0, -1), future: [state.doc, ...state.future], mergeKey: null, mergeAt: 0 } : state;
    }
    case "redo": {
      const next = state.future[0];
      return next ? { doc: next, past: [...state.past, state.doc], future: state.future.slice(1), mergeKey: null, mergeAt: 0 } : state;
    }
    case "replace":
      return { doc: action.doc, past: [...state.past, state.doc].slice(-MAX_UNDO), future: [], mergeKey: null, mergeAt: 0 };
  }
}

const typing = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  return Boolean(element && (element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName)));
};
const same = <T,>(values: T[]) => (values.length && values.every((value) => value === values[0]) ? values[0] : null);
const cleanFormat = (format: TextFormat) => {
  const next = Object.fromEntries(Object.entries(format).filter(([, value]) => value !== undefined && value !== null)) as TextFormat;
  if (next.scale === 1) delete next.scale;
  return Object.keys(next).length ? next : undefined;
};

/**
 * A saved presentation, edited as in PowerPoint: the ribbon (File, Home, Insert, Design, Slide
 * Show, View), the slides down the side (drag to reorder, right-click for more), the slide itself
 * (type into its text; add, drag, resize and turn text boxes, shapes and pictures), speaker notes
 * under it, undo and redo, and every change saved by itself. Mate-E sits on the right, to edit it
 * by asking.
 */
export default function PresentationViewClient({ initial }: { initial: Item }) {
  const router = useRouter();
  const [state, dispatch] = useReducer(history, { doc: { title: initial.title, presentation: initial.presentation }, past: [], future: [], mergeKey: null, mergeAt: 0 });
  const doc = state.doc;
  const deck = doc.presentation;
  const slugRef = useRef(initial.slug);
  const [current, setCurrent] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [focusGroup, setFocusGroup] = useState<"title" | "body" | null>(null);
  const [tab, setTab] = useState<RibbonTab>("home");
  const [saveState, setSaveState] = useState<"saved" | "saving" | "unsaved" | "error">("saved");
  const [preview, setPreview] = useState<CapturePreview | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [looksOpen, setLooksOpen] = useState(false);
  const [picture, setPicture] = useState<"slide" | "object" | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(true);
  const [contentOpen, setContentOpen] = useState(false);
  const [assistantOpen, setAssistantOpenState] = useState(true);
  // Whether the Mate-E panel is open is remembered for next time.
  const setAssistantOpen = useCallback((next: boolean | ((value: boolean) => boolean)) => {
    setAssistantOpenState((value) => {
      const open = typeof next === "function" ? next(value) : next;
      try { window.localStorage.setItem(ASSISTANT_KEY, open ? "open" : "closed"); } catch { /* not remembered */ }
      return open;
    });
  }, []);
  useEffect(() => {
    try { if (window.localStorage.getItem(ASSISTANT_KEY) === "closed") setAssistantOpenState(false); } catch { /* storage blocked */ }
  }, []);
  const [showFrom, setShowFrom] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; kind: "slide" | "object" | "canvas"; slide: number } | null>(null);
  const [downloading, setDownloading] = useState<"pptx" | "notes" | null>(null);
  const [addingPictures, setAddingPictures] = useState(false);
  const [canPaste, setCanPaste] = useState(false);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<"fit" | number>("fit");
  const clipboard = useRef<{ kind: "objects"; objects: SlideObject[]; pasted: number } | { kind: "slide"; slide: Slide } | null>(null);
  const dragFrom = useRef<number | null>(null);
  const savedRef = useRef(JSON.stringify({ title: initial.title, presentation: initial.presentation }));
  const latest = useRef(doc);
  const saving = useRef<Promise<void> | null>(null);
  const autoPictures = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const thumbsRef = useRef<HTMLOListElement>(null);

  useEffect(() => { latest.current = doc; }, [doc]);

  const suggested = useMemo(() => (preview ? parsePresentation(preview.notes) : null), [preview]);
  const readOnly = Boolean(suggested);
  const shown = suggested ?? deck;
  const title = suggested && preview ? preview.title : doc.title;
  const count = shown.slides.length;
  const at = Math.min(current, count - 1);
  const slide = shown.slides[at];
  const theme = deckStyle(shown);
  const objects = useMemo(() => slide.objects ?? [], [slide]);
  const selectedObjects = objects.filter((item) => selected.includes(item.id));

  // --- Changing the deck (every change goes through the undo history) ------------------------
  const change = useCallback((update: (doc: Doc) => Doc, merge?: string) => dispatch({ type: "change", update, merge, now: Date.now() }), []);
  const changeDeck = (update: (presentation: Presentation) => Presentation, merge?: string) => change((value) => ({ ...value, presentation: update(value.presentation) }), merge);
  const changeSlideAt = (index: number, update: (slide: Slide) => Slide, merge?: string) => changeDeck((value) => ({ ...value, slides: value.slides.map((entry, i) => (i === index ? update(entry) : entry)) }), merge);
  const changeSlide = (update: (slide: Slide) => Slide, merge?: string) => changeSlideAt(at, update, merge);
  const setObjects = (next: SlideObject[]) => changeSlide((entry) => ({ ...entry, objects: next }));
  const changeSelected = (update: (item: SlideObject) => SlideObject) => changeSlide((entry) => ({ ...entry, objects: (entry.objects ?? []).map((item) => (selected.includes(item.id) ? update(item) : item)) }));

  function go(next: number) {
    setCurrent(Math.max(0, Math.min(count - 1, next)));
    setSelected([]);
    setEditingId(null);
    setFocusGroup(null);
  }

  // --- Saving by itself, about a second after each change --------------------------------------
  const saveNow = useCallback(async (): Promise<boolean> => {
    while (saving.current) await saving.current;
    const value = latest.current;
    const text = JSON.stringify(value);
    if (text === savedRef.current) { setSaveState("saved"); return true; }
    const last = JSON.parse(savedRef.current) as Doc;
    setSaveState("saving");
    const run = (async () => {
      const response = await fetch(`/api/presentations/${initial.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(value.title !== last.title ? { title: value.title } : {}), notes: JSON.stringify(value.presentation) }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; slug?: string; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't save your changes.");
      savedRef.current = text;
      // A new title changes the address; the page stays as it is.
      if (data.slug && data.slug !== slugRef.current) {
        slugRef.current = data.slug;
        window.history.replaceState(window.history.state, "", presentationHref(initial.id, data.slug));
      }
    })();
    saving.current = run.then(() => undefined, () => undefined);
    try {
      await run;
      setSaveState(JSON.stringify(latest.current) === savedRef.current ? "saved" : "unsaved");
      return true;
    } catch (error) {
      setSaveState("error");
      console.warn("[Presentation] save failed:", error);
      return false;
    } finally {
      saving.current = null;
    }
  }, [initial.id]);

  useEffect(() => {
    if (JSON.stringify(doc) === savedRef.current) return;
    setSaveState((value) => (value === "saving" ? value : "unsaved"));
    const timer = window.setTimeout(() => void saveNow(), 900);
    return () => window.clearTimeout(timer);
  }, [doc, saveNow]);
  // A failed save is tried again a little later.
  useEffect(() => {
    if (saveState !== "error") return;
    const timer = window.setTimeout(() => void saveNow(), 5000);
    return () => window.clearTimeout(timer);
  }, [saveState, saveNow]);
  useEffect(() => {
    if (saveState === "saved") return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [saveState]);

  /** A version saved elsewhere (Mate-E's edit, added pictures) becomes the deck, as one undoable step. */
  function takeSaved(next: Doc) {
    savedRef.current = JSON.stringify(next);
    dispatch({ type: "replace", doc: next });
    setSaveState("saved");
  }

  // --- The stage: the slide as large as fits, or at a chosen zoom -------------------------------
  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setStage({ w: entry.contentRect.width, h: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const fitWidth = Math.max(240, Math.min(stage.w - 48, ((stage.h - 48) * SLIDE_W) / SLIDE_H));
  const slideWidth = zoom === "fit" ? fitWidth : Math.round(1280 * zoom);

  // Keep the current slide's thumbnail in view.
  useEffect(() => {
    const thumb = thumbsRef.current?.children[at] as HTMLElement | undefined;
    thumb?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [at]);

  // --- Mate-E's picture pass, once, for a deck short of pictures ------------------------------
  async function addPictures(auto = false) {
    if (addingPictures || readOnly) return;
    setAddingPictures(true);
    try {
      if (!(await saveNow())) throw new Error("Save your changes first.");
      const response = await fetch(`/api/presentations/${initial.id}/pictures`, { method: "POST" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; added?: number; note?: string; notes?: string; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't add pictures right now.");
      const next = parsePresentation(data.notes ?? "");
      if (next) takeSaved({ title: latest.current.title, presentation: next });
      if (data.added) toast.success(data.note || "Pictures added.");
      else if (!auto) toast.error(data.note || "No pictures could be found or made this time.");
    } catch (error) {
      if (!auto) toast.error(error instanceof Error ? error.message : "Couldn't add pictures right now.");
    } finally {
      setAddingPictures(false);
    }
  }
  // A deck with pictures on fewer than about three quarters of the slides with room for one gets a
  // picture pass the first time it is opened; the note on the deck then says how it went, so once.
  useEffect(() => {
    if (autoPictures.current) return;
    autoPictures.current = true;
    const opened = initial.presentation;
    const tried = (opened.made ?? []).some((line) => /^(Added \d+ picture|Looked for pictures)/.test(line));
    const roomy = opened.slides.filter((entry) => entry.image || pictureFits(entry));
    const content = opened.slides.filter((entry) => !/^(sources?|references?)\b/i.test(entry.title.trim()));
    const target = Math.max(Math.ceil(roomy.length * (3 / 4)), Math.min(roomy.length, Math.ceil(content.length * 0.6)));
    if (!tried && roomy.filter((entry) => entry.image).length < target) void addPictures(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the deck as it was opened
  }, []);

  // --- Slides ---------------------------------------------------------------------------------
  function insertSlide(next: Slide, index = at + 1) {
    if (deck.slides.length >= MAX_SLIDES) { toast.error(`A presentation can have up to ${MAX_SLIDES} slides.`); return; }
    changeDeck((value) => ({ ...value, slides: [...value.slides.slice(0, index), next, ...value.slides.slice(index)] }));
    setCurrent(index);
    setSelected([]);
  }
  function deleteSlideAt(index: number) {
    if (deck.slides.length <= 1) return;
    changeDeck((value) => ({ ...value, slides: value.slides.filter((_, i) => i !== index) }));
    setCurrent(Math.max(0, Math.min(index, deck.slides.length - 2)));
    setSelected([]);
  }
  function moveSlide(from: number, to: number) {
    if (to < 0 || to >= deck.slides.length || from === to) return;
    changeDeck((value) => ({ ...value, slides: moveItem(value.slides, from, to) }));
    setCurrent(to);
  }
  function setLayout(layout: SlideLayout) {
    if (layout === "image" && !slide.image) { setPicture("slide"); return; }
    changeSlide((entry) => {
      const next = layout === "blank" ? { ...entry, layout } : changeLayout(entry, layout);
      const seed = starterSlide(layout);
      if (layout === "chart" && !next.chart) next.chart = seed.chart;
      if (layout === "two_column" && !next.columns.length) next.columns = seed.columns;
      if ((layout === "stats") && !next.stats.length) next.stats = seed.stats;
      if ((layout === "steps" || layout === "cards") && !next.steps.length) next.steps = seed.steps;
      return next;
    });
    if (layout === "chart") setContentOpen(true);
  }

  // --- Objects: text boxes, shapes, pictures --------------------------------------------------
  function addObject(item: SlideObject, edit = false) {
    changeSlide((entry) => ({ ...entry, objects: [...(entry.objects ?? []), item] }));
    setSelected([item.id]);
    setFocusGroup(null);
    setEditingId(edit ? item.id : null);
  }
  const insertTextBox = () => addObject(newObject("text", { ink: theme.ink, font: theme.font }), true);
  const insertShape = (shape: ObjectShape) => addObject(newObject("shape", { shape, accent: theme.accent, font: theme.font }));
  function deleteSelection() {
    if (!selected.length) return;
    setObjects(objects.filter((item) => !selected.includes(item.id)));
    setSelected([]);
    setEditingId(null);
  }
  function copySelection(cut = false) {
    if (selectedObjects.length) {
      clipboard.current = { kind: "objects", objects: structuredClone(selectedObjects), pasted: 0 };
      if (cut) deleteSelection();
    } else {
      clipboard.current = { kind: "slide", slide: structuredClone(slide) };
      if (cut) deleteSlideAt(at);
    }
    setCanPaste(true);
  }
  function paste() {
    const held = clipboard.current;
    if (!held || readOnly) return;
    if (held.kind === "slide") { insertSlide(duplicateSlide(held.slide)); return; }
    held.pasted += 1;
    const copies = copyObjects(held.objects, 0.25 * held.pasted);
    changeSlide((entry) => ({ ...entry, objects: [...(entry.objects ?? []), ...copies] }));
    setSelected(copies.map((item) => item.id));
  }
  function duplicate() {
    if (selectedObjects.length) {
      const copies = copyObjects(selectedObjects);
      changeSlide((entry) => ({ ...entry, objects: [...(entry.objects ?? []), ...copies] }));
      setSelected(copies.map((item) => item.id));
    } else insertSlide(duplicateSlide(slide));
  }

  // --- Formatting -----------------------------------------------------------------------------
  const format: FormatState | null = selectedObjects.length
    ? (() => {
      const drawable = selectedObjects.filter((item) => item.kind !== "image");
      const shapes = selectedObjects.filter((item) => item.kind !== "image" && !(item.kind === "shape" && item.shape === "line"));
      return {
        target: "objects" as const,
        font: same(drawable.map((item) => item.font)),
        size: same(drawable.map((item) => item.size)),
        bold: drawable.length > 0 && drawable.every((item) => item.bold),
        italic: drawable.length > 0 && drawable.every((item) => item.italic),
        underline: drawable.length > 0 && drawable.every((item) => item.underline),
        color: same(drawable.map((item) => item.color)),
        align: same(drawable.map((item) => item.align)),
        valign: same(drawable.map((item) => item.valign)),
        bullets: drawable.length > 0 && drawable.every((item) => item.bullets),
        fill: shapes.length ? same(shapes.map((item) => item.fill)) ?? "" : null,
        line: selectedObjects.length ? same(selectedObjects.map((item) => item.line)) ?? "" : null,
        lineWidth: same(selectedObjects.map((item) => item.lineWidth)),
      };
    })()
    : focusGroup
      ? (() => {
        const style = slide.format?.[focusGroup] ?? {};
        return {
          target: focusGroup,
          font: style.font ?? null,
          size: null,
          bold: style.bold ?? (focusGroup === "title" && theme.headingFont !== "impact"),
          italic: Boolean(style.italic),
          underline: Boolean(style.underline),
          color: style.color ?? null,
          align: style.align ?? null,
          valign: null, bullets: null, fill: null, line: null, lineWidth: null,
        };
      })()
      : null;

  function applyFormat(patch: FormatPatch) {
    if (readOnly || !format) return;
    if (format.target === "objects") {
      changeSelected((item) => {
        const next = { ...item };
        if (patch.font) next.font = patch.font;
        if (patch.size) next.size = patch.size;
        if (patch.grow) next.size = patch.grow > 0 ? FONT_STEPS.find((size) => size > item.size) ?? item.size + 12 : [...FONT_STEPS].reverse().find((size) => size < item.size) ?? Math.max(6, item.size - 2);
        for (const key of ["bold", "italic", "underline", "bullets"] as const) if (patch[key] !== undefined) next[key] = patch[key]!;
        if (patch.color !== undefined) next.color = patch.color ?? theme.ink;
        if (patch.align) next.align = patch.align;
        if (patch.valign) next.valign = patch.valign;
        if (patch.fill !== undefined && item.kind !== "image") next.fill = patch.fill;
        if (patch.line !== undefined) next.line = patch.line;
        if (patch.lineWidth !== undefined) { next.lineWidth = patch.lineWidth; if (!next.line) next.line = theme.ink; }
        return next;
      });
      return;
    }
    const group = format.target;
    changeSlide((entry) => {
      const style: TextFormat = { ...(entry.format?.[group] ?? {}) };
      if (patch.font !== undefined) style.font = patch.font ?? undefined;
      if (patch.grow) style.scale = Math.round(Math.min(2, Math.max(0.5, (style.scale ?? 1) + patch.grow * 0.1)) * 100) / 100;
      for (const key of ["bold", "italic", "underline"] as const) if (patch[key] !== undefined) style[key] = patch[key];
      if (patch.color !== undefined) style.color = patch.color ?? undefined;
      if (patch.align) style.align = patch.align;
      const cleaned = cleanFormat(style);
      const formatNext = { ...(entry.format ?? {}), [group]: cleaned };
      if (!cleaned) delete formatNext[group];
      const rest = { ...entry };
      if (formatNext.title || formatNext.body) rest.format = formatNext;
      else delete rest.format;
      return rest;
    });
  }
  function clearFormat() {
    if (!format || readOnly) return;
    if (format.target === "objects") {
      changeSelected((item) => ({ ...item, bold: false, italic: false, underline: false, font: theme.font, color: item.kind === "shape" ? "FFFFFF" : theme.ink }));
      return;
    }
    const group = format.target;
    changeSlide((entry) => {
      const rest = { ...entry, format: { ...(entry.format ?? {}) } };
      delete rest.format[group];
      if (!rest.format.title && !rest.format.body) delete (rest as Partial<Slide>).format;
      return rest;
    });
  }

  // --- Look -----------------------------------------------------------------------------------
  function setLook(look: ThemeId | DeckStyle) {
    changeDeck((value) => (typeof look === "string"
      ? { ...value, theme: look }
      : { ...value, theme: "custom", style: look, ...(value.designed ?? value.style ? { designed: value.designed ?? value.style } : {}) }));
  }

  // --- File -----------------------------------------------------------------------------------
  async function download(kind: "pptx" | "notes") {
    setDownloading(kind);
    try {
      await saveNow();
      const response = await fetch(`/api/presentations/${initial.id}/${kind === "pptx" ? "download" : "notes"}`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      const name = doc.title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "presentation";
      link.download = kind === "pptx" ? `${name}.pptx` : `${name} - speaker notes.docx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error(kind === "pptx" ? "Couldn't create the PowerPoint file. Try again." : "Couldn't create the notes file. Try again.");
    } finally {
      setDownloading(null);
    }
  }
  async function copyText() {
    try {
      await navigator.clipboard.writeText(`${doc.title}\n\n${presentationText(deck)}`);
      toast.success("Copied to your clipboard.");
    } catch {
      toast.error("Couldn't copy the text.");
    }
  }
  async function deleteDeck() {
    if (!(await confirmDialog({ title: `Delete "${doc.title}"?`, message: "This can't be undone.", confirmLabel: "Delete", tone: "danger" }))) return;
    try {
      const response = await fetch(`/api/presentations/${initial.id}`, { method: "DELETE" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't delete that presentation.");
      savedRef.current = JSON.stringify(latest.current);
      setSaveState("saved");
      toast.success("Presentation deleted.");
      router.push("/capture?make=presentation");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't delete that presentation.");
    }
  }

  // --- Keyboard shortcuts, as in PowerPoint ---------------------------------------------------
  useEffect(() => {
    if (showFrom !== null) return;
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const inText = typing(event.target);
      const target = event.target as HTMLElement | null;
      if (key === "f5") { event.preventDefault(); void saveNow(); setShowFrom(event.shiftKey ? at : 0); return; }
      if (mod && key === "s") { event.preventDefault(); void saveNow(); return; }
      // Bold, italic and underline while typing in the slide's text or a box format that text.
      if (mod && ["b", "i", "u"].includes(key) && !event.altKey) {
        const placeholder = target?.dataset.placeholderField;
        if (!inText || placeholder || target?.hasAttribute("data-object-editor")) {
          if (!format && !placeholder) return;
          event.preventDefault();
          const name = key === "b" ? "bold" : key === "i" ? "italic" : "underline";
          if (placeholder && !selectedObjects.length) {
            const group = placeholder === "title" ? "title" : "body";
            setFocusGroup(group);
            const style = slide.format?.[group] ?? {};
            const now = name === "bold" ? style.bold ?? (group === "title" && theme.headingFont !== "impact") : Boolean(style[name]);
            changeSlide((entry) => ({ ...entry, format: { ...(entry.format ?? {}), [group]: cleanFormat({ ...(entry.format?.[group] ?? {}), [name]: !now }) } }));
          } else applyFormat({ [name]: !format?.[name] });
          return;
        }
      }
      if (inText || readOnly) return;
      if (mod && key === "z" && !event.shiftKey) { event.preventDefault(); dispatch({ type: "undo" }); setSelected([]); return; }
      if (mod && (key === "y" || (key === "z" && event.shiftKey))) { event.preventDefault(); dispatch({ type: "redo" }); setSelected([]); return; }
      if (mod && key === "m") { event.preventDefault(); insertSlide(starterSlide("bullets")); return; }
      if (mod && key === "d") { event.preventDefault(); duplicate(); return; }
      if (mod && key === "c") { if (window.getSelection()?.toString()) return; event.preventDefault(); copySelection(); return; }
      if (mod && key === "x") { event.preventDefault(); copySelection(true); return; }
      if (mod && key === "v") { if (clipboard.current) { event.preventDefault(); paste(); } return; }
      if (mod && key === "a") { event.preventDefault(); setSelected(objects.map((item) => item.id)); return; }
      const inThumbs = thumbsRef.current?.contains(target as Node);
      if (key === "delete" || key === "backspace") {
        if (selected.length) { event.preventDefault(); deleteSelection(); }
        else if (inThumbs) { event.preventDefault(); deleteSlideAt(at); }
        return;
      }
      if (key === "escape") { setSelected([]); setEditingId(null); setMenu(null); return; }
      if ((key === "enter" || key === "f2") && selectedObjects.length === 1 && selectedObjects[0].kind !== "image") { event.preventDefault(); setEditingId(selectedObjects[0].id); return; }
      if (key.startsWith("arrow")) {
        if (selected.length) {
          event.preventDefault();
          const step = mod ? 0.01 : event.shiftKey ? 0.5 : 0.05;
          const dx = key === "arrowleft" ? -step : key === "arrowright" ? step : 0;
          const dy = key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
          changeSlide((entry) => ({ ...entry, objects: (entry.objects ?? []).map((item) => (selected.includes(item.id) ? { ...item, x: Math.round((item.x + dx) * 100) / 100, y: Math.round((item.y + dy) * 100) / 100 } : item)) }), `nudge:${selected.join()}`);
          return;
        }
        if (inThumbs && mod && (key === "arrowup" || key === "arrowdown")) { event.preventDefault(); moveSlide(at, at + (key === "arrowup" ? -1 : 1)); return; }
        event.preventDefault();
        go(at + (key === "arrowleft" || key === "arrowup" ? -1 : 1));
        return;
      }
      if (key === "pagedown") { event.preventDefault(); go(at + 1); }
      if (key === "pageup") { event.preventDefault(); go(at - 1); }
      if (key === "home" && inThumbs) go(0);
      if (key === "end" && inThumbs) go(count - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Right-click menus close on any click elsewhere, or Esc.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("blur", close);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("blur", close); };
  }, [menu]);

  const api: RibbonApi = {
    theme,
    canUndo: state.past.length > 0 && !readOnly, canRedo: state.future.length > 0 && !readOnly,
    undo: () => { dispatch({ type: "undo" }); setSelected([]); }, redo: () => { dispatch({ type: "redo" }); setSelected([]); },
    canCopy: true, canPaste: canPaste && !readOnly, cut: () => copySelection(true), copy: () => copySelection(), paste,
    layout: slide.layout, hidden: Boolean(slide.hidden), slideCount: count, maxSlides: MAX_SLIDES,
    newSlide: (layout) => insertSlide(starterSlide(layout)), setLayout, duplicateSlide: () => insertSlide(duplicateSlide(slide)), deleteSlide: () => deleteSlideAt(at),
    toggleHidden: () => changeSlide((entry) => { const next = { ...entry }; if (entry.hidden) delete next.hidden; else next.hidden = true; return next; }),
    resetSlide: () => changeSlide((entry) => { const next = { ...entry }; delete next.format; delete next.background; return next; }),
    format, applyFormat, clearFormat,
    hasSelection: selected.length > 0, deleteSelection,
    insertTextBox, insertShape, insertPicture: () => setPicture("object"), slidePicture: () => setPicture("slide"), hasSlidePicture: Boolean(slide.image),
    insertChart: () => { const next = starterSlide("chart"); next.title = "Chart"; insertSlide(next); setContentOpen(true); },
    arrange: (how) => setObjects(arrange(objects, selected, how)),
    align: (how) => setObjects(alignOnSlide(objects, selected, how)),
    rotate: (by) => changeSelected((item) => ({ ...item, rotate: (((item.rotate + by) % 360) + 360) % 360 })),
    findReplace: () => setFindOpen(true),
    openLooks: () => setLooksOpen((value) => !value), looksOpen,
    background: slide.background ?? null,
    setBackground: (color) => changeSlide((entry) => { const next = { ...entry }; if (color) next.background = color; else delete next.background; return next; }),
    backgroundAll: () => changeDeck((value) => ({ ...value, slides: value.slides.map((entry) => { const next = { ...entry }; if (slide.background) next.background = slide.background; else delete next.background; return next; }) })),
    present: (fromStart) => { void saveNow(); setShowFrom(fromStart ? 0 : at); },
    notesOpen, toggleNotes: () => setNotesOpen((value) => !value), contentOpen, toggleContent: () => setContentOpen((value) => !value), assistantOpen, toggleAssistant: () => setAssistantOpen((value) => !value),
    download: (kind) => void download(kind), downloading, copyText: () => void copyText(), deleteDeck: () => void deleteDeck(), addPictures: () => void addPictures(), addingPictures, readOnly,
  };

  const saveLabel = { saved: "All changes saved", saving: "Saving…", unsaved: "Unsaved changes", error: "Couldn't save. Retrying…" }[saveState];

  return (
    <div className="flex min-h-[calc(100dvh-5.5rem)] flex-col bg-slate-100 md:h-[calc(100dvh-5.5rem)]">
      {/* Title bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-2 py-2 sm:gap-2 sm:px-3">
        <Link href="/capture?make=presentation" className="rounded-md px-2 py-1 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-950" title="Back to Capture">←</Link>
        <DeckSwitcher currentId={initial.id} beforeLeave={saveNow} />
        <input
          value={title}
          readOnly={readOnly}
          onChange={(event) => change((value) => ({ ...value, title: event.target.value.slice(0, 160) }), "title")}
          aria-label="Presentation title"
          className="min-w-0 flex-1 basis-[calc(100%-3rem)] rounded-md border border-transparent px-2 py-1 text-base sm:basis-0 font-semibold text-slate-950 outline-none hover:border-slate-300 focus:border-sky-500"
        />
        <span role="status" className={`ml-auto text-xs sm:ml-0 ${saveState === "error" ? "text-rose-700" : "text-slate-500"}`}>{saveLabel}</span>
        <div className="flex items-center gap-0.5">
          <button type="button" onClick={api.undo} disabled={!api.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" className="rounded-md p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-30"><svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" /></svg></button>
          <button type="button" onClick={api.redo} disabled={!api.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo" className="rounded-md p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-30"><svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" /></svg></button>
        </div>
        {!assistantOpen ? (
          <button type="button" onClick={() => setAssistantOpen(true)} aria-controls="capture-assistant-panel" title="Open the Mate-E panel" className="hidden items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 py-1 pl-1 pr-3 text-sm font-medium text-teal-950 hover:bg-teal-100 md:inline-flex">
            <LogoMark small />Edit with Mate-E
          </button>
        ) : null}
        <button type="button" onClick={() => api.present(false)} title="Present from this slide (Shift+F5)" className="inline-flex items-center gap-1.5 rounded-full bg-sky-700 px-3 py-1.5 text-sm sm:px-3.5 font-medium text-white hover:bg-sky-800">
          <svg viewBox="0 0 24 24" width={14} height={14} fill="currentColor" aria-hidden="true"><path d="M7 4v16l13-8z" /></svg>Present
        </button>
        <button type="button" onClick={() => void download("pptx")} disabled={downloading === "pptx"} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-60 sm:px-3.5">{downloading === "pptx" ? "Preparing…" : "Download"}</button>
      </div>

      <DeckRibbon tab={tab} setTab={setTab} api={api} />

      {suggested && preview ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-200 bg-emerald-50 px-4 py-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800">Mate-E&apos;s suggested edit</p>
            <p className="mt-0.5 text-sm text-emerald-950">{preview.summary}</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={preview.discard} disabled={preview.applying} className="rounded-full border border-emerald-300 bg-white px-4 py-1.5 text-sm font-medium text-emerald-900 hover:bg-emerald-100">Discard</button>
            <button type="button" onClick={preview.apply} disabled={preview.applying} className="rounded-full bg-emerald-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60">{preview.applying ? "Applying…" : "Apply"}</button>
          </div>
        </div>
      ) : null}
      {looksOpen && !readOnly ? (
        <div className="border-b border-slate-200 bg-white px-4 pb-3">
          <LookPicker presentation={deck} subject={doc.title} current={theme} disabled={readOnly} onPick={(look) => setLook(look)} />
        </div>
      ) : null}
      {picture && !readOnly ? (
        <div className="border-b border-slate-200 bg-white px-4 pb-3">
          <PicturePanel
            key={`${picture}:${at}`}
            slideNumber={at + 1}
            title={slide.title}
            image={picture === "slide" ? slide.image : null}
            imageStyle={theme.imageStyle}
            heading={picture === "object" ? "Insert a picture" : undefined}
            onSet={(image: SlideImage | null) => {
              if (picture === "object") { if (image) addObject(newObject("image", { image })); setPicture(null); return; }
              changeSlide((entry) => (image ? { ...entry, image, ...(["bullets", "blank"].includes(entry.layout) ? { layout: "image" as const } : {}) } : entry.layout === "image" ? { ...changeLayout(entry, "bullets"), image: null } : { ...entry, image: null }));
            }}
            onClose={() => setPicture(null)}
          />
        </div>
      ) : null}
      {findOpen ? <FindReplace presentation={deck} readOnly={readOnly} onClose={() => setFindOpen(false)} onGo={(index) => go(index)} onReplace={(find, replace, matchCase) => {
        const result = replaceInDeck(deck, find, replace, matchCase);
        if (result.count) changeDeck(() => result.presentation);
        toast.success(result.count ? `Replaced ${result.count} match${result.count === 1 ? "" : "es"}.` : "No matches found.");
      }} /> : null}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* The slides, down the side (across, on a phone) */}
        <nav aria-label="Slides" className="order-2 shrink-0 border-slate-200 bg-white md:order-none md:w-48 md:overflow-y-auto md:border-r">
          <ol
            ref={thumbsRef}
            className="flex gap-2 overflow-x-auto p-2 md:flex-col md:overflow-visible"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const from = dragFrom.current;
              if (from !== null && dropAt !== null) moveSlide(from, dropAt > from ? dropAt - 1 : dropAt);
              dragFrom.current = null;
              setDropAt(null);
            }}
          >
            {shown.slides.map((entry, index) => (
              <li
                key={index}
                draggable={!readOnly}
                onDragStart={(event) => { dragFrom.current = index; event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", String(index)); }}
                onDragOver={(event) => {
                  event.preventDefault();
                  const box = event.currentTarget.getBoundingClientRect();
                  const vertical = window.matchMedia("(min-width: 768px)").matches;
                  setDropAt((vertical ? event.clientY > box.top + box.height / 2 : event.clientX > box.left + box.width / 2) ? index + 1 : index);
                }}
                onDragEnd={() => { dragFrom.current = null; setDropAt(null); }}
                className={`relative flex w-36 shrink-0 gap-1.5 md:w-auto ${dropAt === index ? "before:absolute before:-top-1.5 before:inset-x-0 before:h-0.5 before:bg-sky-500 max-md:before:inset-y-0 max-md:before:-left-1.5 max-md:before:top-0 max-md:before:h-auto max-md:before:w-0.5" : ""} ${dropAt === index + 1 && index === shown.slides.length - 1 ? "after:absolute after:-bottom-1.5 after:inset-x-0 after:h-0.5 after:bg-sky-500" : ""}`}
              >
                <span className={`w-4 shrink-0 pt-0.5 text-right text-[11px] ${entry.hidden ? "text-slate-400 line-through" : "text-slate-600"}`}>{index + 1}</span>
                <button
                  type="button"
                  onClick={() => go(index)}
                  onContextMenu={(event) => { event.preventDefault(); go(index); if (!readOnly) setMenu({ x: event.clientX, y: event.clientY, kind: "slide", slide: index }); }}
                  aria-label={`Slide ${index + 1}: ${entry.title || "Untitled"}${entry.hidden ? " (hidden)" : ""}`}
                  aria-current={index === at ? "true" : undefined}
                  className={`block min-w-0 flex-1 overflow-hidden rounded-[3px] border-2 outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${index === at ? "border-sky-500" : "border-transparent hover:border-slate-300"} ${entry.hidden ? "opacity-45" : ""}`}
                >
                  <SlideView slide={entry} theme={theme} index={index} thumbnail />
                </button>
              </li>
            ))}
          </ol>
        </nav>

        {/* The slide and its notes */}
        <main className="order-1 flex min-h-0 min-w-0 flex-1 flex-col md:order-none">
          <div ref={stageRef} className="flex min-h-[16rem] flex-1 overflow-auto p-6" onPointerDown={(event) => { if (event.target === event.currentTarget) { setSelected([]); setFocusGroup(null); } }}>
            <div className="m-auto shadow-[0_6px_30px_rgba(15,23,42,0.18)]" style={{ width: slideWidth }}>
              {readOnly ? (
                <SlideView slide={slide} theme={theme} index={at} />
              ) : (
                <SlideCanvas
                  slide={slide}
                  theme={theme}
                  index={at}
                  selected={selected}
                  onSelect={(ids) => { setSelected(ids); if (ids.length) setFocusGroup(null); }}
                  onObjects={setObjects}
                  editingId={editingId}
                  onEditing={setEditingId}
                  onEdit={(field, value) => changeSlide((entry) => applyTextEdit(entry, field, value))}
                  onPicture={() => setPicture("slide")}
                  onFocusField={(group) => { setFocusGroup(group); setSelected([]); }}
                  onContextMenu={({ x, y, onObject }) => setMenu({ x, y, kind: onObject ? "object" : "canvas", slide: at })}
                />
              )}
            </div>
          </div>
          {notesOpen ? (
            <div className="border-t border-slate-200 bg-white px-4 py-2">
              <label htmlFor="speaker-notes" className="sr-only">Speaker notes for slide {at + 1}</label>
              <textarea
                id="speaker-notes"
                value={slide.notes}
                readOnly={readOnly}
                onChange={(event) => changeSlide((entry) => ({ ...entry, notes: event.target.value.slice(0, 3000) }), `notes:${at}`)}
                placeholder="Click to add notes"
                rows={3}
                className="w-full resize-y rounded-md border border-transparent px-1 py-1 text-sm leading-6 text-slate-800 outline-none hover:border-slate-200 focus:border-sky-400"
              />
            </div>
          ) : null}
          {/* Status bar */}
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50 px-3 py-1 text-[11px] text-slate-600">
            <span aria-live="polite">Slide {at + 1} of {count}{slide.hidden ? " · hidden in the slide show" : ""}</span>
            {shown.made?.length ? <span className="hidden max-w-[40ch] truncate lg:inline" title={shown.made.join(" ")}>{shown.made.at(-1)}</span> : null}
            <span className="ml-auto" />
            <button type="button" onClick={() => setNotesOpen((value) => !value)} className="rounded px-1.5 py-0.5 hover:bg-slate-200">{notesOpen ? "Hide notes" : "Notes"}</button>
            <button type="button" onClick={() => setShortcutsOpen(true)} className="rounded px-1.5 py-0.5 hover:bg-slate-200">Shortcuts</button>
            <label className="flex items-center gap-1">
              Zoom
              <select value={String(zoom)} onChange={(event) => setZoom(event.target.value === "fit" ? "fit" : Number(event.target.value))} className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[11px]">
                <option value="fit">Fit</option>
                {[50, 75, 100, 125, 150, 200].map((value) => <option key={value} value={value / 100}>{value}%</option>)}
              </select>
            </label>
          </div>
        </main>

        {contentOpen && !readOnly ? (
          <aside aria-label="Slide content" className="order-3 border-slate-200 bg-white p-4 md:w-80 md:overflow-y-auto md:border-l">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Slide {at + 1} content</h2>
              <button type="button" onClick={() => setContentOpen(false)} className="rounded px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-100">Close</button>
            </div>
            <SlideEditor key={at} slide={slide} onChange={(next) => changeSlide(() => next, `content:${at}`)} />
          </aside>
        ) : null}

        {/* Mate-E: a panel on the right, a sheet on phones */}
        {sheetOpen ? <div aria-hidden="true" onClick={() => setSheetOpen(false)} className="fixed inset-0 z-[55] bg-slate-950/30 md:hidden" /> : null}
        <aside
          id="capture-assistant-panel"
          aria-label="Mate-E"
          className={`${sheetOpen ? "flex" : "hidden"} fixed inset-x-0 bottom-0 z-[56] h-[min(34rem,85dvh)] flex-col rounded-t-[1.5rem] border border-slate-200 bg-white p-4 shadow-2xl md:static md:z-auto md:h-auto md:w-[320px] md:shrink-0 md:rounded-none md:border-y-0 md:border-r-0 md:shadow-none ${assistantOpen ? "md:flex" : "md:hidden"} md:overflow-y-auto`}
        >
          <div className="mb-2 flex justify-between">
            <span className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Edit with Mate-E</span>
            <button type="button" onClick={() => { setSheetOpen(false); setAssistantOpen(false); }} className="rounded-full border border-slate-300 bg-white px-3 py-0.5 text-xs font-medium text-slate-700">Close</button>
          </div>
          <CaptureAssistant
            kind="presentation"
            currentId={initial.id}
            currentTitle={doc.title}
            busy={saveState !== "saved"}
            onPreview={setPreview}
            onApplied={(id, saved) => {
              if (id !== initial.id) { router.refresh(); return; }
              const next = parsePresentation(saved.notes);
              if (next) takeSaved({ title: saved.title, presentation: next });
              if (saved.slug && saved.slug !== slugRef.current) {
                slugRef.current = saved.slug;
                window.history.replaceState(window.history.state, "", presentationHref(initial.id, saved.slug));
              }
            }}
          />
        </aside>
      </div>
      {!sheetOpen ? (
        <button type="button" onClick={() => setSheetOpen(true)} aria-controls="capture-assistant-panel" aria-expanded={false} className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full border border-teal-200 bg-white py-2 pl-2 pr-4 text-sm font-semibold text-slate-950 shadow-lg md:hidden">
          <LogoMark small />
          Edit with Mate-E
        </button>
      ) : null}

      {menu ? (
        <div role="menu" aria-label="More" className="fixed z-[90] min-w-48 rounded-lg border border-slate-200 bg-white p-1 text-xs shadow-xl" style={{ left: Math.min(menu.x, window.innerWidth - 210), top: Math.min(menu.y, window.innerHeight - 300) }} onPointerDown={(event) => event.stopPropagation()}>
          {(menu.kind === "object"
            ? [["Cut", () => copySelection(true)], ["Copy", () => copySelection()], ["Paste", paste, !canPaste], ["Duplicate", duplicate], ["Bring to front", () => api.arrange("front")], ["Send to back", () => api.arrange("back")], ["Edit text", () => selectedObjects[0] && setEditingId(selectedObjects[0].id), selectedObjects.length !== 1 || selectedObjects[0].kind === "image"], ["Delete", deleteSelection]]
            : menu.kind === "canvas"
              ? [["Paste", paste, !canPaste], ["Text box", insertTextBox], ["Picture…", () => setPicture("object")], ["Layout: blank", () => setLayout("blank")], ["Format background…", () => setTab("design")], ["Slide content…", () => setContentOpen(true)]]
              : [["New slide", () => insertSlide(starterSlide("bullets"), menu.slide + 1)], ["Duplicate slide", () => insertSlide(duplicateSlide(deck.slides[menu.slide]), menu.slide + 1)], ["Delete slide", () => deleteSlideAt(menu.slide), count <= 1], [deck.slides[menu.slide]?.hidden ? "Unhide slide" : "Hide slide", api.toggleHidden], ["Move up", () => moveSlide(menu.slide, menu.slide - 1), menu.slide === 0], ["Move down", () => moveSlide(menu.slide, menu.slide + 1), menu.slide === count - 1], ["Copy slide", () => { clipboard.current = { kind: "slide", slide: structuredClone(deck.slides[menu.slide]) }; setCanPaste(true); }], ["Paste slide", paste, clipboard.current?.kind !== "slide"]]
          ).map(([label, run, disabled]) => (
            <button key={label as string} type="button" role="menuitem" disabled={Boolean(disabled)} onClick={() => { setMenu(null); (run as () => void)(); }} className="block w-full rounded-md px-3 py-1.5 text-left text-slate-800 hover:bg-slate-100 disabled:opacity-40">{label as string}</button>
          ))}
        </div>
      ) : null}

      {shortcutsOpen ? <Shortcuts onClose={() => setShortcutsOpen(false)} /> : null}
      {showFrom !== null ? <SlideShow presentation={shown} start={showFrom} onClose={(last) => { setShowFrom(null); go(last); }} /> : null}
    </div>
  );
}

/** Find, find the next slide with it, and replace every match (notes and text boxes included). */
function FindReplace({ presentation, readOnly, onClose, onGo, onReplace }: { presentation: Presentation; readOnly: boolean; onClose: () => void; onGo: (index: number) => void; onReplace: (find: string, replace: string, matchCase: boolean) => void }) {
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [next, setNext] = useState(0);
  const found = findInDeck(presentation, find, matchCase);
  const field = "min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm outline-none focus:border-sky-500";
  return (
    <div role="dialog" aria-label="Find and replace" className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-2" onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <input autoFocus value={find} onChange={(event) => { setFind(event.target.value); setNext(0); }} placeholder="Find" aria-label="Find" className={field} />
      <input value={replace} onChange={(event) => setReplace(event.target.value)} placeholder="Replace with" aria-label="Replace with" className={field} disabled={readOnly} />
      <label className="flex items-center gap-1 text-xs text-slate-700"><input type="checkbox" checked={matchCase} onChange={(event) => setMatchCase(event.target.checked)} />Match case</label>
      <span className="text-xs text-slate-500">{find ? `${found.count} match${found.count === 1 ? "" : "es"} on ${found.slides.length} slide${found.slides.length === 1 ? "" : "s"}` : ""}</span>
      <button type="button" disabled={!found.slides.length} onClick={() => { onGo(found.slides[next % found.slides.length]); setNext((value) => value + 1); }} className="rounded-full border border-slate-300 px-3 py-1 text-xs font-medium hover:bg-slate-50 disabled:opacity-40">Find next</button>
      <button type="button" disabled={!found.count || readOnly} onClick={() => onReplace(find, replace, matchCase)} className="rounded-full bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40">Replace all</button>
      <button type="button" onClick={onClose} className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100">Close</button>
    </div>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  ["Ctrl+Z / Ctrl+Y", "Undo / redo"], ["Ctrl+M", "New slide"], ["Ctrl+D", "Duplicate the slide or selection"], ["Ctrl+C / X / V", "Copy, cut, paste (boxes, shapes, pictures or the slide)"],
  ["Delete", "Delete the selection (or the slide, in the slide list)"], ["Arrows", "Move the selection (Shift: further, Ctrl: finer); otherwise change slide"], ["Ctrl+↑ / ↓", "Move the slide up or down (in the slide list)"],
  ["Enter or F2", "Type into the selected box or shape"], ["Ctrl+B / I / U", "Bold, italic, underline"], ["Ctrl+A", "Select everything on the slide"], ["Shift+drag a corner", "Resize keeping the shape"], ["Alt while dragging", "Move without snapping"],
  ["F5 / Shift+F5", "Present from the beginning / from this slide"], ["Ctrl+S", "Save now (it saves by itself too)"],
];
function Shortcuts({ onClose }: { onClose: () => void }) {
  return (
    <div role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/40 p-4" onClick={onClose} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <div className="max-h-[80dvh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-950">Keyboard shortcuts</h2>
          <button type="button" autoFocus onClick={onClose} className="rounded px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-100">Close</button>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
          {SHORTCUTS.map(([keys, what]) => (<Fragment key={keys}><dt className="font-mono text-slate-900">{keys}</dt><dd className="text-slate-600">{what}</dd></Fragment>))}
        </dl>
      </div>
    </div>
  );
}
