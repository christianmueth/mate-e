"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { LogoMark } from "@/components/AnimatedLogo";
import { confirmDialog } from "@/components/AppDialog";
import CaptureAssistant, { type CapturePreview } from "@/components/CaptureAssistant";
import SectionIcon from "@/components/SectionIcon";
import CaptureLibrary, { SOURCE_LABEL } from "@/components/CaptureLibrary";
import LookPicker from "@/components/LookPicker";
import PicturePanel from "@/components/PicturePanel";
import SlideEditor from "@/components/SlideEditor";
import SlideView from "@/components/SlideView";
import { applyTextEdit, changeLayout, deckStyle, emptySlide, MAX_SLIDES, normalizePresentation, parsePresentation, pictureFits, presentationText, type DeckStyle, type Presentation, type Slide, type SlideImage, type ThemeId } from "@/lib/presentationContent";
import { presentationHref } from "@/lib/routes";

type Item = { id: string; slug: string; title: string; source: string | null; createdAt: string; presentation: Presentation };

const pill = "rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-60";
const chip = "rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40";

/** A saved presentation: its slides, by-hand editing, Mate-E's edits and the PowerPoint download. Laid out like a briefing's page. */
export default function PresentationViewClient({ initial }: { initial: Item }) {
  const router = useRouter();
  const [item, setItem] = useState(initial);
  const [current, setCurrent] = useState(0);
  const [draft, setDraft] = useState<{ title: string; presentation: Presentation } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [preview, setPreview] = useState<CapturePreview | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [looksOpen, setLooksOpen] = useState(false);
  const [pictureOpen, setPictureOpen] = useState(false);
  const [addingPictures, setAddingPictures] = useState(false);
  const [downloadingNotes, setDownloadingNotes] = useState(false);
  const autoPictures = useRef(false);
  const articleRef = useRef<HTMLElement>(null);
  const thumbsRef = useRef<HTMLOListElement>(null);

  useEffect(() => setItem(initial), [initial]);

  const editing = draft !== null;
  const dirty = Boolean(draft && (draft.title !== item.title || JSON.stringify(draft.presentation) !== JSON.stringify(item.presentation)));
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const suggested = useMemo(() => (preview ? parsePresentation(preview.notes) : null), [preview]);
  const hasPreview = Boolean(preview);
  useEffect(() => {
    if (!hasPreview || !window.matchMedia("(max-width: 767px)").matches) return;
    // The suggested version is shown on the page, so get the sheet out of its way.
    setSheetOpen(false);
    articleRef.current?.scrollIntoView({ block: "start" });
  }, [hasPreview]);
  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setSheetOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheetOpen]);

  const shown = draft?.presentation ?? suggested ?? item.presentation;
  const title = draft?.title ?? (suggested && preview ? preview.title : item.title);
  const count = shown.slides.length;
  const at = Math.min(current, count - 1);
  const slide = shown.slides[at];

  function go(next: number) {
    setCurrent(Math.max(0, Math.min(count - 1, next)));
  }
  // Keep the current slide's thumbnail in view, scrolling only the strip.
  useEffect(() => {
    const strip = thumbsRef.current;
    const thumb = strip?.children[at] as HTMLElement | undefined;
    if (strip && thumb) strip.scrollTo({ left: thumb.offsetLeft - strip.clientWidth / 2 + thumb.clientWidth / 2, behavior: "smooth" });
  }, [at]);

  function setSlides(slides: Slide[]) {
    setDraft((value) => value && { ...value, presentation: { ...value.presentation, slides } });
  }
  function addSlide() {
    setSlides([...shown.slides.slice(0, at + 1), emptySlide(), ...shown.slides.slice(at + 1)]);
    setCurrent(at + 1);
  }
  function moveSlide(by: -1 | 1) {
    const slides = [...shown.slides];
    [slides[at], slides[at + by]] = [slides[at + by], slides[at]];
    setSlides(slides);
    setCurrent(at + by);
  }
  function removeSlide() {
    setSlides(shown.slides.filter((_, index) => index !== at));
    setCurrent(Math.max(0, at - 1));
  }

  /** A rename changes the address: move to it, otherwise just reload the server data. */
  function followAddress(slug: string | undefined) {
    if (slug && slug !== item.slug) router.replace(presentationHref(item.id, slug));
    else router.refresh();
  }

  /** `quiet`: a change made on the slide itself, saved without reloading the page. */
  async function patch(body: { title?: string; presentation?: Presentation }, quiet = false) {
    const response = await fetch(`/api/presentations/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: body.title, ...(body.presentation ? { notes: JSON.stringify(body.presentation) } : {}) }),
    });
    const data = (await response.json().catch(() => null)) as { ok?: boolean; title?: string; notes?: string; slug?: string; error?: string } | null;
    if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't save your changes.");
    setItem((value) => ({ ...value, title: data.title ?? value.title, slug: data.slug ?? value.slug, presentation: parsePresentation(data.notes ?? "") ?? value.presentation }));
    setLibraryVersion((value) => value + 1);
    if (!quiet) followAddress(data.slug);
  }

  /**
   * A change made right on the slide (its text, its picture): part of the edit when one is open,
   * otherwise saved straight away (and undone on the page if saving fails).
   */
  async function commit(next: Presentation) {
    if (draft) {
      setDraft({ ...draft, presentation: next });
      return;
    }
    const before = item.presentation;
    setItem((value) => ({ ...value, presentation: next }));
    try {
      await patch({ presentation: next }, true);
    } catch (error) {
      setItem((value) => ({ ...value, presentation: before }));
      toast.error(error instanceof Error ? error.message : "Couldn't save that change.");
    }
  }
  function changeSlide(change: (slide: Slide) => Slide) {
    const base = draft?.presentation ?? item.presentation;
    void commit({ ...base, slides: base.slides.map((entry, index) => (index === at ? change(entry) : entry)) });
  }
  function setPicture(image: SlideImage | null) {
    changeSlide((entry) => (image ? { ...entry, image } : entry.layout === "image" ? { ...changeLayout(entry, "bullets"), image: null } : { ...entry, image: null }));
  }

  /** Photos or illustrations for the slides that have none (Mate-E picks what each should show). */
  async function addPictures(auto = false) {
    if (addingPictures || draft) return;
    setAddingPictures(true);
    try {
      const response = await fetch(`/api/presentations/${item.id}/pictures`, { method: "POST" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; added?: number; note?: string; notes?: string; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't add pictures right now.");
      const next = parsePresentation(data.notes ?? "");
      if (next) setItem((value) => ({ ...value, presentation: next }));
      setLibraryVersion((value) => value + 1);
      if (data.added) toast.success(data.note || "Pictures added.");
      else if (!auto) toast.error(data.note || "No pictures could be found or made this time.");
    } catch (error) {
      if (!auto) toast.error(error instanceof Error ? error.message : "Couldn't add pictures right now.");
    } finally {
      setAddingPictures(false);
    }
  }
  // A deck with pictures on fewer than about two thirds of the slides with room for one gets a
  // picture pass of its own (with its own time) the first time it is opened, a new deck included;
  // the note under the title then says how it went, so it runs once.
  useEffect(() => {
    if (autoPictures.current) return;
    autoPictures.current = true;
    const deck = initial.presentation;
    const tried = (deck.made ?? []).some((line) => /^(Added \d+ picture|Looked for pictures)/.test(line));
    const roomy = deck.slides.filter((entry) => entry.image || pictureFits(entry));
    const content = deck.slides.filter((entry) => !/^(sources?|references?)\b/i.test(entry.title.trim()));
    const target = Math.max(Math.ceil(roomy.length * (3 / 4)), Math.min(roomy.length, Math.ceil(content.length * 0.6)));
    const short = roomy.filter((entry) => entry.image).length < target;
    if (!tried && short) void addPictures(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the deck as it was opened
  }, []);

  async function save() {
    if (!draft || saving) return;
    const clean = normalizePresentation(draft.presentation);
    if (!clean) {
      toast.error("Add something to at least one slide first.");
      return;
    }
    setSaving(true);
    try {
      await patch({ title: draft.title, presentation: clean });
      setDraft(null);
      toast.success("Presentation saved.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save your changes.");
    } finally {
      setSaving(false);
    }
  }

  async function cancel() {
    if (dirty && !(await confirmDialog({ title: "Discard your changes?", message: "Your edits to this presentation haven't been saved.", confirmLabel: "Discard", cancelLabel: "Keep editing", tone: "danger" }))) return;
    setDraft(null);
  }

  /** A preset by its id, or a designed or remixed look (the deck keeps the look first made for it). */
  async function setLook(look: ThemeId | DeckStyle) {
    if (saving) return;
    const base = draft?.presentation ?? item.presentation;
    const next: Presentation = typeof look === "string"
      ? { ...base, theme: look }
      : { ...base, theme: "custom", style: look, ...(base.designed ?? base.style ? { designed: base.designed ?? base.style } : {}) };
    if (draft) {
      setDraft({ ...draft, presentation: next });
      return;
    }
    const before = item.presentation;
    setItem({ ...item, presentation: next });
    setSaving(true);
    try {
      await patch({ presentation: next }, true);
    } catch (error) {
      setItem((value) => ({ ...value, presentation: before }));
      toast.error(error instanceof Error ? error.message : "Couldn't change the colors.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (deleting || !(await confirmDialog({ title: `Delete "${item.title}"?`, message: "This can't be undone.", confirmLabel: "Delete", tone: "danger" }))) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/presentations/${item.id}`, { method: "DELETE" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't delete that presentation.");
      toast.success("Presentation deleted.");
      router.push("/capture?make=presentation");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't delete that presentation.");
      setDeleting(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${item.title}\n\n${presentationText(item.presentation)}`);
      toast.success("Copied to your clipboard.");
    } catch {
      toast.error("Couldn't copy the text.");
    }
  }

  /** The PowerPoint file (with the speaker notes under each slide), or the notes alone as a Word document. */
  async function download(kind: "pptx" | "notes") {
    const setBusy = kind === "pptx" ? setDownloading : setDownloadingNotes;
    setBusy(true);
    try {
      const response = await fetch(`/api/presentations/${item.id}/${kind === "pptx" ? "download" : "notes"}`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      const name = item.title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "presentation";
      link.download = kind === "pptx" ? `${name}.pptx` : `${name} - speaker notes.docx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error(kind === "pptx" ? "Couldn't create the PowerPoint file. Try again." : "Couldn't create the notes file. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-[1200px] gap-6 p-4 pb-24 md:grid-cols-[minmax(0,1fr)_280px] md:p-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <main className="ai-rise min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/capture?make=presentation" className="text-sm font-medium text-slate-600 hover:text-slate-950">← Back to Capture</Link>
          {editing ? (
            <div className="flex gap-2">
              <button type="button" onClick={() => void cancel()} disabled={saving} className={pill}>Cancel</button>
              <button type="button" onClick={() => void save()} disabled={saving || !dirty} className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600">
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setDraft({ title: item.title, presentation: item.presentation })} disabled={saving || hasPreview} title={hasPreview ? "Apply or discard Mate-E's suggestion first" : undefined} className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60">Edit</button>
              <button type="button" onClick={() => void remove()} disabled={deleting} className="rounded-full border border-rose-200 bg-white px-4 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60">{deleting ? "Deleting…" : "Delete"}</button>
              <button type="button" onClick={() => void copy()} className={pill}>Copy text</button>
              <button type="button" onClick={() => void download("pptx")} disabled={downloading} title="Speaker notes are included under each slide" className={pill}>{downloading ? "Preparing…" : "Download PowerPoint + notes"}</button>
              <button type="button" onClick={() => void download("notes")} disabled={downloadingNotes} className={pill}>{downloadingNotes ? "Preparing…" : "Speaker notes (Word)"}</button>
            </div>
          )}
        </div>

        <article ref={articleRef} className={`scroll-mt-20 rounded-[1.5rem] bg-white p-5 md:p-8 ${suggested && !editing ? "border-2 border-emerald-300 shadow-sm" : "ai-card ai-ring shadow-[0_24px_80px_rgba(15,118,110,0.10)]"}`}>
          {suggested && preview && !editing ? (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3">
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
          <p className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-teal-700"><SectionIcon name="slides" />Capture presentation</p>
          {draft ? (
            <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} maxLength={160} aria-label="Presentation title" className="mt-1 w-full rounded-xl border border-slate-300 px-2 py-1 text-3xl font-semibold tracking-tight text-slate-950 outline-none focus:border-slate-900" />
          ) : (
            <h1 className="ai-title mt-2 w-fit pb-1 text-3xl font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h1>
          )}
          <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-500">
              <span suppressHydrationWarning>{new Date(item.createdAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
              {` · ${count} slide${count === 1 ? "" : "s"}`}
              {item.source && SOURCE_LABEL[item.source] ? ` · from ${SOURCE_LABEL[item.source]}` : ""}
            </p>
            <button
              type="button"
              aria-expanded={looksOpen}
              onClick={() => setLooksOpen((open) => !open)}
              className={chip}
            >
              Look: {deckStyle(shown).label} {looksOpen ? "▴" : "▾"}
            </button>
          </div>
          {shown.made?.length ? <p className="mt-2 text-xs leading-5 text-slate-500">{shown.made.join(" ")}</p> : null}
          {looksOpen ? (
            <LookPicker
              presentation={shown}
              subject={title}
              current={deckStyle(shown)}
              disabled={!editing && (saving || hasPreview)}
              onPick={(look) => void setLook(look)}
            />
          ) : null}

          <div
            tabIndex={0}
            aria-label="Slides. Use the left and right arrow keys to move between them."
            onKeyDown={(event) => {
              if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
              event.preventDefault();
              go(at + (event.key === "ArrowRight" ? 1 : -1));
            }}
            className="mt-6 overflow-hidden rounded-xl border border-teal-100 shadow-[0_16px_44px_rgba(15,118,110,0.16)] outline-none focus-visible:ring-4 focus-visible:ring-teal-200"
          >
            <SlideView
              slide={slide}
              theme={deckStyle(shown)}
              index={at}
              onEdit={hasPreview && !editing ? undefined : (field, value) => changeSlide((entry) => applyTextEdit(entry, field, value))}
              onPicture={hasPreview && !editing ? undefined : () => setPictureOpen(true)}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500">{hasPreview && !editing ? "Apply or discard Mate-E's suggestion to edit the slides." : "Click any text on the slide to change it. Changes save when you click away."}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setPictureOpen((open) => !open)} disabled={hasPreview && !editing} aria-expanded={pictureOpen} className={chip}>{slide.image ? "Change picture" : "Add a picture"}</button>
              {!editing ? (
                <button type="button" onClick={() => void addPictures()} disabled={addingPictures || hasPreview} className={chip}>{addingPictures ? "Adding pictures… (about a minute)" : "Add pictures to all slides"}</button>
              ) : null}
            </div>
          </div>
          {addingPictures ? <p role="status" className="mt-2 rounded-lg bg-teal-50 px-3 py-2 text-xs text-teal-900">Finding photos and making illustrations for the slides that need them. You can keep reading meanwhile.</p> : null}
          {pictureOpen && !(hasPreview && !editing) ? (
            <PicturePanel
              key={at}
              slideNumber={at + 1}
              title={slide.title}
              image={slide.image}
              imageStyle={deckStyle(shown).imageStyle}
              onSet={(image) => setPicture(image)}
              onClose={() => setPictureOpen(false)}
            />
          ) : null}
          <div className="mt-3 flex items-center justify-between gap-3">
            <button type="button" onClick={() => go(at - 1)} disabled={at === 0} className={chip}>← Previous</button>
            <p aria-live="polite" className="text-xs font-medium text-slate-600">Slide {at + 1} of {count}</p>
            <button type="button" onClick={() => go(at + 1)} disabled={at === count - 1} className={chip}>Next →</button>
          </div>
          <ol ref={thumbsRef} aria-label="All slides" className="relative mt-3 flex gap-2 overflow-x-auto p-1">
            {shown.slides.map((entry, index) => (
              <li key={index} className="w-32 shrink-0">
                <button type="button" onClick={() => go(index)} aria-label={`Go to slide ${index + 1}: ${entry.title || "Untitled"}`} aria-current={index === at ? "true" : undefined} className={`block w-full overflow-hidden rounded-lg border-2 ${index === at ? "border-teal-500" : "border-slate-200"}`}>
                  <SlideView slide={entry} theme={deckStyle(shown)} index={index} thumbnail />
                </button>
              </li>
            ))}
          </ol>

          <div className="mt-5 border-t border-teal-100 pt-5">
            {editing ? (
              <>
                <div className="mb-4 flex flex-wrap gap-2">
                  <button type="button" onClick={addSlide} disabled={count >= MAX_SLIDES} className={chip}>+ Add slide</button>
                  <button type="button" onClick={() => moveSlide(-1)} disabled={at === 0} className={chip}>Move earlier</button>
                  <button type="button" onClick={() => moveSlide(1)} disabled={at === count - 1} className={chip}>Move later</button>
                  <button type="button" onClick={removeSlide} disabled={count === 1} className={`${chip} text-rose-700`}>Delete slide</button>
                </div>
                <SlideEditor key={at} slide={slide} onChange={(next) => setSlides(shown.slides.map((entry, index) => (index === at ? next : entry)))} />
              </>
            ) : (
              <>
                <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Speaker notes</h2>
                <p className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-700">{slide.notes || "No notes for this slide."}</p>
              </>
            )}
          </div>
        </article>
      </main>

      {/* Same side panel as a briefing: always fits the window, and a sheet on phones. */}
      <aside className="ai-rise flex min-w-0 flex-col gap-4 md:sticky md:top-[5.5rem] md:h-[calc(100dvh-6.5rem)] md:self-start">
        {sheetOpen ? <div aria-hidden="true" onClick={() => setSheetOpen(false)} className="fixed inset-0 z-[55] bg-slate-950/30 md:hidden" /> : null}
        <div
          id="capture-assistant-panel"
          className={`${sheetOpen ? "flex" : "hidden"} fixed inset-x-0 bottom-0 z-[56] h-[min(34rem,85dvh)] flex-col ai-card rounded-t-[1.5rem] border border-slate-200 bg-white p-4 shadow-2xl md:static md:z-auto md:flex md:h-auto md:min-h-0 md:flex-[2] md:overflow-y-auto md:rounded-[1.5rem] md:shadow-sm`}
        >
          <button type="button" onClick={() => setSheetOpen(false)} className="mb-2 self-end rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 md:hidden">Close</button>
          <CaptureAssistant
            kind="presentation"
            currentId={item.id}
            currentTitle={item.title}
            busy={editing}
            onPreview={setPreview}
            onApplied={(id, saved) => {
              setLibraryVersion((value) => value + 1);
              if (id !== item.id) {
                router.refresh();
                return;
              }
              setItem((value) => ({ ...value, title: saved.title, slug: saved.slug ?? value.slug, presentation: parsePresentation(saved.notes) ?? value.presentation }));
              followAddress(saved.slug);
            }}
          />
        </div>
        <div className="ai-card flex max-h-[24rem] min-h-0 flex-col rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm md:max-h-none md:min-h-[13rem] md:flex-1 md:[@media(max-height:640px)]:hidden">
          <CaptureLibrary kind="presentation" currentId={item.id} compact refreshKey={libraryVersion} />
          <Link href="/capture?make=presentation" className="mt-3 rounded-full bg-slate-950 px-4 py-2 text-center text-sm font-medium text-white hover:bg-slate-800">New presentation</Link>
        </div>
      </aside>
      {!sheetOpen ? (
        <button type="button" onClick={() => setSheetOpen(true)} aria-controls="capture-assistant-panel" aria-expanded={false} className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full border border-teal-200 bg-white py-2 pl-2 pr-4 text-sm font-semibold text-slate-950 shadow-lg md:hidden">
          <LogoMark small />
          Edit with Mate-E
        </button>
      ) : null}
    </div>
  );
}
