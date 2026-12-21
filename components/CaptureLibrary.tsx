"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { CaptureSummary } from "@/lib/captures";
import Skeleton from "@/components/Skeleton";
import SectionIcon, { SectionGlyph } from "@/components/SectionIcon";
import { captureHref, presentationHref } from "@/lib/routes";
import { confirmDialog } from "@/components/AppDialog";

/** Browsable list of the user's past captures (briefings or presentations), with search and delete. */

export type CaptureKind = "briefing" | "presentation";
/** What each kind is called, and where it lives. */
export const CAPTURE_KINDS = {
  briefing: { api: "/api/captures", one: "capture briefing", many: "capture briefings", heading: "Capture briefings", icon: "library", href: captureHref },
  presentation: { api: "/api/presentations", one: "capture presentation", many: "capture presentations", heading: "Capture presentations", icon: "slides", href: presentationHref },
} as const;

export const SOURCE_LABEL: Record<string, string> = { text: "Text", pdf: "PDF", pptx: "Slides", url: "Link", video: "Video", audio: "Audio", subtitle: "Captions", image: "Picture", do: "Do conversation", draft: "Goal draft", agent: "Background job" };

function formatDate(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

export default function CaptureLibrary({ kind = "briefing", currentId, compact = false, refreshKey = 0 }: { kind?: CaptureKind; currentId?: string; compact?: boolean; refreshKey?: number }) {
  const names = CAPTURE_KINDS[kind];
  const [captures, setCaptures] = useState<CaptureSummary[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`${names.api}${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`, { cache: "no-store", signal: controller.signal })
        .then(async (response) => {
          const data = (await response.json().catch(() => null)) as { ok?: boolean; captures?: CaptureSummary[]; error?: string } | null;
          if (!response.ok || !data?.ok) throw new Error(data?.error || `Couldn't load your ${names.many}.`);
          setCaptures(data.captures ?? []);
          setError(null);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setError(err instanceof Error ? err.message : `Couldn't load your ${names.many}.`);
          setCaptures((current) => current ?? []);
        });
    }, query ? 250 : 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, refreshKey, names]);

  async function remove(capture: CaptureSummary) {
    if (!(await confirmDialog({ title: `Delete "${capture.title}"?`, message: "This can't be undone.", confirmLabel: "Delete", tone: "danger" }))) return;
    setDeletingId(capture.id);
    try {
      const response = await fetch(`${names.api}/${capture.id}`, { method: "DELETE" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || `Couldn't delete that ${names.one}.`);
      setCaptures((current) => (current ?? []).filter((item) => item.id !== capture.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Couldn't delete that ${names.one}.`);
    } finally {
      setDeletingId(null);
    }
  }

  const loading = captures === null;
  const isSearching = query.trim().length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-sm font-semibold text-slate-950"><SectionIcon name={names.icon} />{names.heading}</h2>
        {captures && captures.length ? <span className="text-xs text-slate-500">{captures.length}{captures.length >= 50 ? "+" : ""}</span> : null}
      </div>
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search titles and contents"
        aria-label={`Search ${names.many}`}
        className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
      />

      <div className={compact ? "-mx-1.5 mt-1.5 min-h-0 flex-1 space-y-2.5 overflow-y-auto p-1.5" : "-mx-1.5 mt-1.5 max-h-[420px] min-h-0 flex-1 space-y-2.5 overflow-y-auto p-1.5"}>
        {loading ? (
          <Skeleton label={`Loading your ${names.many}…`} className="" rowClassName="h-16" />
        ) : error && !captures?.length ? (
          <p className="text-sm text-rose-700">{error}</p>
        ) : !captures?.length ? (
          <p className="rounded-2xl border border-dashed border-teal-200 bg-teal-50/40 px-4 py-6 text-center text-sm text-slate-500">
            {isSearching ? `No ${names.many} match that search.` : `Your ${names.many} will show up here. Paste notes or upload a file to make your first one.`}
          </p>
        ) : (
          captures.map((capture) => {
            const active = capture.id === currentId;
            return (
              <div
                key={capture.id}
                className={`ai-card glow-card group relative rounded-xl border bg-white px-3 py-2.5 shadow-sm ${active ? "ai-ring" : ""}`}
              >
                <Link href={names.href(capture.id, capture.slug)} className="flex items-start gap-3 rounded-lg outline-none focus-visible:ring-4 focus-visible:ring-teal-200" aria-current={active ? "page" : undefined}>
                  <span className={`glow-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${active ? "bg-teal-700 text-white" : "bg-teal-50 text-teal-700"}`}><SectionGlyph name={names.icon} /></span>
                  <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-950 sm:group-focus-within:pr-12 sm:group-hover:pr-12 max-sm:pr-12">{capture.title}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    {formatDate(capture.createdAt)}
                    {capture.source && SOURCE_LABEL[capture.source] ? ` · ${SOURCE_LABEL[capture.source]}` : ""}
                  </span>
                  {compact || !capture.preview ? null : <span className="mt-1 line-clamp-2 text-xs leading-5 text-slate-600">{capture.preview}</span>}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => void remove(capture)}
                  disabled={deletingId === capture.id}
                  className="absolute right-2 top-2 rounded-full px-2 py-1 text-[11px] font-medium text-slate-400 opacity-100 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                >
                  {deletingId === capture.id ? "…" : "Delete"}
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
