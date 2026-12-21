"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { CaptureSummary } from "@/lib/captures";
import Skeleton from "@/components/Skeleton";
import SectionIcon from "@/components/SectionIcon";
import { captureHref } from "@/lib/routes";
import { confirmDialog } from "@/components/AppDialog";

/** Browsable list of the user's past captures, with search and delete. */

const SOURCE_LABEL: Record<string, string> = { text: "Text", pdf: "PDF", pptx: "Slides", url: "Link", video: "Video", audio: "Audio", subtitle: "Captions", do: "Do conversation" };

function formatDate(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

export default function CaptureLibrary({ currentId, compact = false, refreshKey = 0 }: { currentId?: string; compact?: boolean; refreshKey?: number }) {
  const [captures, setCaptures] = useState<CaptureSummary[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/captures${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`, { cache: "no-store", signal: controller.signal })
        .then(async (response) => {
          const data = (await response.json().catch(() => null)) as { ok?: boolean; captures?: CaptureSummary[]; error?: string } | null;
          if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't load your capture briefings.");
          setCaptures(data.captures ?? []);
          setError(null);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setError(err instanceof Error ? err.message : "Couldn't load your capture briefings.");
          setCaptures((current) => current ?? []);
        });
    }, query ? 250 : 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, refreshKey]);

  async function remove(capture: CaptureSummary) {
    if (!(await confirmDialog({ title: `Delete "${capture.title}"?`, message: "This can't be undone.", confirmLabel: "Delete", tone: "danger" }))) return;
    setDeletingId(capture.id);
    try {
      const response = await fetch(`/api/captures/${capture.id}`, { method: "DELETE" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't delete that capture.");
      setCaptures((current) => (current ?? []).filter((item) => item.id !== capture.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't delete that capture.");
    } finally {
      setDeletingId(null);
    }
  }

  const loading = captures === null;
  const isSearching = query.trim().length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-sm font-semibold text-slate-950"><SectionIcon name="library" />Capture briefings</h2>
        {captures && captures.length ? <span className="text-xs text-slate-500">{captures.length}{captures.length >= 50 ? "+" : ""}</span> : null}
      </div>
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search titles and contents"
        aria-label="Search capture briefings"
        className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
      />

      <div className={compact ? "mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto" : "mt-3 max-h-[420px] min-h-0 flex-1 space-y-2 overflow-y-auto pr-1"}>
        {loading ? (
          <Skeleton label="Loading your capture briefings…" className="" rowClassName="h-16" />
        ) : error && !captures?.length ? (
          <p className="text-sm text-rose-700">{error}</p>
        ) : !captures?.length ? (
          <p className="rounded-2xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
            {isSearching ? "No capture briefings match that search." : "Your capture briefings will show up here. Paste notes or upload a file to make your first one."}
          </p>
        ) : (
          captures.map((capture) => {
            const active = capture.id === currentId;
            return (
              <div
                key={capture.id}
                className={active
                  ? "group relative rounded-2xl border border-teal-300 bg-teal-50 px-3 py-2.5"
                  : "group relative rounded-2xl border border-slate-200 bg-white px-3 py-2.5 hover:border-slate-300 hover:bg-slate-50"
                }
              >
                <Link href={captureHref(capture.id, capture.slug)} className="block pr-14" aria-current={active ? "page" : undefined}>
                  <p className="truncate text-sm font-medium text-slate-950">{capture.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {formatDate(capture.createdAt)}
                    {capture.source && SOURCE_LABEL[capture.source] ? ` · ${SOURCE_LABEL[capture.source]}` : ""}
                  </p>
                  {compact || !capture.preview ? null : <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-600">{capture.preview}</p>}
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
