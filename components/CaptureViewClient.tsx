"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import CaptureLibrary from "@/components/CaptureLibrary";
import CaptureAssistant, { type CapturePreview } from "@/components/CaptureAssistant";
import dynamic from "next/dynamic";
import { marked } from "marked";
import MarkdownText from "@/components/MarkdownText";
import { HTML_MARKER, htmlBody, isHtmlNotes, notesToPlainText } from "@/lib/captureContent";
import { sanitizeCaptureHtml } from "@/lib/sanitizeHtml";
import { EXPORT_FORMATS, type ExportFormat } from "@/lib/captureExport";
import { captureHref } from "@/lib/routes";
import CaptureEmailPanel from "@/components/CaptureEmailPanel";
import { confirmDialog } from "@/components/AppDialog";

// The editor is only needed once someone clicks Edit.
const CaptureEditor = dynamic(() => import("@/components/CaptureEditor"), {
  ssr: false,
  loading: () => <div className="min-h-[60vh] animate-pulse rounded-xl border border-slate-200 bg-slate-50" />,
});

type InitialBriefing = {
  notes: string;
  title: string;
  source: string;
  deckId: string;
  /** Readable address, /briefings/<slug>. */
  slug?: string;
  createdAt?: string;
};

const SOURCE_LABEL: Record<string, string> = { text: "Text", pdf: "PDF", pptx: "Slides", url: "Link", video: "Video", audio: "Audio", subtitle: "Captions", do: "Do conversation" };

export default function CaptureViewClient({ initialBriefing }: { initialBriefing?: InitialBriefing | null }) {
  const router = useRouter();
  const [briefing, setBriefing] = useState<InitialBriefing | null>(initialBriefing ?? null);
  const [loading, setLoading] = useState(!initialBriefing);
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftNotes, setDraftNotes] = useState("");
  const [editorStartHtml, setEditorStartHtml] = useState("");
  const [notesChanged, setNotesChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  // Saved rich text is sanitized in the browser, so it renders after mount.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dirty = Boolean(briefing && editing && (draftTitle !== briefing.title || notesChanged));

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  function startEditing() {
    if (!briefing) return;
    setDraftTitle(briefing.title);
    // Older captures are markdown: convert once, then they are saved as rich text.
    const startHtml = sanitizeCaptureHtml(isHtmlNotes(briefing.notes) ? htmlBody(briefing.notes) : (marked.parse(briefing.notes, { async: false }) as string));
    setEditorStartHtml(startHtml);
    setDraftNotes(startHtml);
    setNotesChanged(false);
    setEditing(true);
  }

  async function cancelEditing() {
    if (dirty && !(await confirmDialog({ title: "Discard your changes?", message: "Your edits to this capture haven't been saved.", confirmLabel: "Discard", cancelLabel: "Keep editing", tone: "danger" }))) return;
    setEditing(false);
  }

  /** A rename changes the address: move to it, otherwise just reload the server data. */
  function followAddress(slug: string | undefined) {
    if (briefing?.deckId && slug && slug !== briefing.slug) router.replace(captureHref(briefing.deckId, slug));
    else router.refresh();
  }

  async function save() {
    if (!briefing?.deckId || saving) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/captures/${briefing.deckId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: draftTitle, ...(notesChanged ? { notes: `${HTML_MARKER}${sanitizeCaptureHtml(draftNotes)}` } : {}) }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; title?: string; notes?: string; slug?: string; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't save your changes.");
      setBriefing({ ...briefing, title: data.title ?? draftTitle, notes: data.notes ?? draftNotes, slug: data.slug ?? briefing.slug });
      setEditing(false);
      toast.success("Capture saved.");
      followAddress(data.slug);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save your changes.");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (initialBriefing) {
      setBriefing(initialBriefing);
      setLoading(false);
      return;
    }
    // Fallback for captures that couldn't be saved: the generator leaves the result here.
    const storedData = sessionStorage.getItem("latestStudyNotes");
    if (!storedData) {
      router.replace("/capture");
      return;
    }
    try {
      const data = JSON.parse(storedData) as { notes?: string; title?: string; source?: string; deckId?: string };
      if (data.deckId) {
        router.replace(captureHref(data.deckId));
        return;
      }
      setBriefing({ notes: data.notes || "", title: data.title || "Capture", source: data.source || "", deckId: "" });
    } catch {
      router.replace("/capture");
    } finally {
      setLoading(false);
    }
  }, [initialBriefing, router]);

  const [deleting, setDeleting] = useState(false);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [preview, setPreview] = useState<CapturePreview | null>(null);
  const showing = !editing && preview ? { ...briefing, title: preview.title, notes: preview.notes } : briefing;
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const downloadRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!downloadOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!downloadRef.current?.contains(event.target as Node)) setDownloadOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setDownloadOpen(false);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [downloadOpen]);

  async function remove() {
    if (!briefing?.deckId || deleting) return;
    if (!(await confirmDialog({ title: `Delete "${briefing.title}"?`, message: "This can't be undone.", confirmLabel: "Delete", tone: "danger" }))) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/captures/${briefing.deckId}`, { method: "DELETE" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't delete that capture.");
      toast.success("Capture deleted.");
      router.push("/capture");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't delete that capture.");
      setDeleting(false);
    }
  }

  async function downloadAs(format: ExportFormat) {
    if (!briefing || exporting) return;
    setDownloadOpen(false);
    setExporting(format);
    try {
      const { exportCapture } = await import("@/lib/captureExport");
      await exportCapture({ title: briefing.title, notes: briefing.notes }, format);
    } catch (err) {
      console.error("[Capture] export failed:", err);
      toast.error("Couldn't create that file. Try another format.");
    } finally {
      setExporting(null);
    }
  }

  async function copy() {
    if (!briefing) return;
    try {
      await navigator.clipboard.writeText(notesToPlainText(briefing.notes));
      toast.success("Copied to your clipboard.");
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  }

  return (
    <div className="mx-auto grid max-w-[1200px] gap-6 p-4 md:p-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <main className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/capture" className="text-sm font-medium text-slate-600 hover:text-slate-950">
            ← Back to Capture
          </Link>
          {briefing && editing ? (
            <div className="flex gap-2 print:hidden">
              <button type="button" onClick={() => void cancelEditing()} disabled={saving} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50">
                Cancel
              </button>
              <button type="button" onClick={() => void save()} disabled={saving || !dirty} className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600">
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          ) : briefing ? (
            <div className="flex gap-2 print:hidden">
              {briefing.deckId ? (
                <>
                  <button type="button" onClick={startEditing} className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
                    Edit
                  </button>
                  <button type="button" onClick={() => void remove()} disabled={deleting} className="rounded-full border border-rose-200 bg-white px-4 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60">
                    {deleting ? "Deleting…" : "Delete"}
                  </button>
                </>
              ) : null}
              <button type="button" onClick={() => void copy()} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50">
                Copy
              </button>
              <div ref={downloadRef} className="relative">
                <button
                  type="button"
                  onClick={() => setDownloadOpen((current) => !current)}
                  disabled={Boolean(exporting)}
                  aria-expanded={downloadOpen}
                  aria-haspopup="menu"
                  className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-60"
                >
                  {exporting ? "Preparing…" : "Download ▾"}
                </button>
                {downloadOpen ? (
                  <div role="menu" className="absolute right-0 z-20 mt-2 w-48 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1 shadow-lg">
                    {EXPORT_FORMATS.map((item) => (
                      <button
                        key={item.format}
                        type="button"
                        role="menuitem"
                        onClick={() => void downloadAs(item.format)}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-50"
                      >
                        <span>{item.label}</span>
                        <span className="text-xs text-slate-500">{item.detail}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        {briefing?.deckId && briefing.source === "draft" && !editing ? <CaptureEmailPanel deckId={briefing.deckId} notes={briefing.notes} /> : null}

        {loading || !briefing ? (
          <div className="animate-pulse space-y-4 rounded-[1.5rem] border border-slate-200 bg-white p-6">
            <div className="h-8 w-1/3 rounded bg-slate-200" />
            <div className="h-4 w-full rounded bg-slate-200" />
            <div className="h-4 w-full rounded bg-slate-200" />
            <div className="h-4 w-2/3 rounded bg-slate-200" />
          </div>
        ) : (
          <article className={!editing && preview ? "rounded-[1.5rem] border-2 border-emerald-300 bg-white p-6 shadow-sm md:p-8" : "rounded-[1.5rem] border border-slate-200 bg-white p-6 shadow-sm md:p-8"}>
            {!editing && preview ? (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 print:hidden">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800">Mate-E&apos;s suggested edit</p>
                  <p className="mt-0.5 text-sm text-emerald-950">{preview.summary}</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={preview.discard} disabled={preview.applying} className="rounded-full border border-emerald-300 bg-white px-4 py-1.5 text-sm font-medium text-emerald-900 hover:bg-emerald-100">
                    Discard
                  </button>
                  <button type="button" onClick={preview.apply} disabled={preview.applying} className="rounded-full bg-emerald-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
                    {preview.applying ? "Applying…" : "Apply"}
                  </button>
                </div>
              </div>
            ) : null}
            {briefing.source === "do" ? (
              <p className="mb-4 rounded-xl bg-violet-50 px-3 py-2 text-sm text-violet-900 print:hidden">
                Built from your Do conversation ·{" "}
                <Link href="/do#assistant" className="font-medium underline underline-offset-2 hover:text-violet-950">View conversation</Link>
              </p>
            ) : null}
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">Capture briefing</p>
            {editing ? (
              <input
                value={draftTitle}
                onChange={(event) => setDraftTitle(event.target.value)}
                maxLength={160}
                aria-label="Capture briefing title"
                className="mt-1 w-full rounded-xl border border-slate-300 px-2 py-1 text-3xl font-semibold tracking-tight text-slate-950 outline-none focus:border-slate-900"
              />
            ) : (
              <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-950">{showing?.title}</h1>
            )}
            <p className="mt-1 text-sm text-slate-500">
              {briefing.createdAt ? new Date(briefing.createdAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : "Just now"}
              {briefing.source && SOURCE_LABEL[briefing.source] ? ` · from ${SOURCE_LABEL[briefing.source]}` : ""}
              {briefing.deckId ? "" : " · not saved"}
            </p>
            <div className="mt-6 border-t border-slate-100 pt-6">
              {editing ? (
                <>
                  <CaptureEditor
                    initialHtml={editorStartHtml}
                    onChange={(html) => {
                      setDraftNotes(html);
                      setNotesChanged(true);
                    }}
                    onSave={() => void save()}
                  />
                  <p className="mt-2 text-xs text-slate-500 print:hidden">Paste or drop images straight into the text. Ctrl+S saves.</p>
                </>
              ) : (
                isHtmlNotes(showing?.notes ?? "") ? (
                  <div className="capture-doc text-[15px] leading-7 text-slate-800" dangerouslySetInnerHTML={{ __html: mounted ? sanitizeCaptureHtml(htmlBody(showing?.notes ?? "")) : "" }} />
                ) : (
                  <MarkdownText text={showing?.notes ?? ""} className="space-y-3 text-[15px] leading-7 text-slate-800" />
                )
              )}
            </div>
          </article>
        )}
      </main>

      <aside className="flex flex-col gap-4 print:hidden lg:sticky lg:top-6 lg:h-[calc(100vh-6.5rem)]">
        <div className="flex h-[32rem] min-h-0 flex-col rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm lg:h-auto lg:flex-[2]">
          <CaptureAssistant
            currentId={briefing?.deckId || undefined}
            currentTitle={briefing?.title}
            busy={editing}
            onPreview={setPreview}
            onApplied={(captureId, saved) => {
              setLibraryVersion((current) => current + 1);
              if (briefing?.deckId === captureId) {
                setBriefing({ ...briefing, ...saved, slug: saved.slug ?? briefing.slug });
                followAddress(saved.slug);
              } else {
                router.refresh();
              }
            }}
          />
        </div>
        <div className="flex max-h-[24rem] min-h-0 flex-col rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm lg:max-h-none lg:min-h-[13rem] lg:flex-1">
          <CaptureLibrary currentId={briefing?.deckId || undefined} compact refreshKey={libraryVersion} />
          <Link href="/capture" className="mt-3 rounded-full bg-slate-950 px-4 py-2 text-center text-sm font-medium text-white hover:bg-slate-800">
            New capture
          </Link>
        </div>
      </aside>
    </div>
  );
}
