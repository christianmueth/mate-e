"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import CaptureLibrary from "@/components/CaptureLibrary";
import MarkdownText from "@/components/MarkdownText";

type InitialBriefing = {
  notes: string;
  title: string;
  source: string;
  deckId: string;
  createdAt?: string;
};

const SOURCE_LABEL: Record<string, string> = { text: "Text", pdf: "PDF", pptx: "Slides", url: "Link", video: "Video", audio: "Audio", subtitle: "Captions" };

export default function StudyNotesViewClient({ initialBriefing }: { initialBriefing?: InitialBriefing | null }) {
  const router = useRouter();
  const [briefing, setBriefing] = useState<InitialBriefing | null>(initialBriefing ?? null);
  const [loading, setLoading] = useState(!initialBriefing);

  useEffect(() => {
    if (initialBriefing) {
      setBriefing(initialBriefing);
      setLoading(false);
      return;
    }
    // Fallback for captures that couldn't be saved: the generator leaves the result here.
    const storedData = sessionStorage.getItem("latestStudyNotes");
    if (!storedData) {
      router.replace("/app/workspace/whiteboard");
      return;
    }
    try {
      const data = JSON.parse(storedData) as { notes?: string; title?: string; source?: string; deckId?: string };
      if (data.deckId) {
        router.replace(`/app/study-notes/view?deckId=${encodeURIComponent(data.deckId)}`);
        return;
      }
      setBriefing({ notes: data.notes || "", title: data.title || "Capture", source: data.source || "", deckId: "" });
    } catch {
      router.replace("/app/workspace/whiteboard");
    } finally {
      setLoading(false);
    }
  }, [initialBriefing, router]);

  async function copy() {
    if (!briefing) return;
    try {
      await navigator.clipboard.writeText(briefing.notes);
      toast.success("Copied to your clipboard.");
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  }

  return (
    <div className="mx-auto grid max-w-[1200px] gap-6 p-4 md:p-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <main className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/app/workspace/whiteboard" className="text-sm font-medium text-slate-600 hover:text-slate-950">
            ← Back to Capture
          </Link>
          {briefing ? (
            <div className="flex gap-2 print:hidden">
              <button type="button" onClick={() => void copy()} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50">
                Copy
              </button>
              <button type="button" onClick={() => window.print()} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50">
                Print
              </button>
            </div>
          ) : null}
        </div>

        {loading || !briefing ? (
          <div className="animate-pulse space-y-4 rounded-[1.5rem] border border-slate-200 bg-white p-6">
            <div className="h-8 w-1/3 rounded bg-slate-200" />
            <div className="h-4 w-full rounded bg-slate-200" />
            <div className="h-4 w-full rounded bg-slate-200" />
            <div className="h-4 w-2/3 rounded bg-slate-200" />
          </div>
        ) : (
          <article className="rounded-[1.5rem] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">Capture</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-950">{briefing.title}</h1>
            <p className="mt-1 text-sm text-slate-500">
              {briefing.createdAt ? new Date(briefing.createdAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : "Just now"}
              {briefing.source && SOURCE_LABEL[briefing.source] ? ` · from ${SOURCE_LABEL[briefing.source]}` : ""}
              {briefing.deckId ? "" : " · not saved"}
            </p>
            <div className="mt-6 border-t border-slate-100 pt-6">
              <MarkdownText text={briefing.notes} className="space-y-3 text-[15px] leading-7 text-slate-800" />
            </div>
          </article>
        )}
      </main>

      <aside className="print:hidden lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)]">
        <div className="flex h-full max-h-[70vh] flex-col rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm lg:max-h-none">
          <CaptureLibrary currentId={briefing?.deckId || undefined} compact />
          <Link href="/app/workspace/whiteboard" className="mt-3 rounded-full bg-slate-950 px-4 py-2 text-center text-sm font-medium text-white hover:bg-slate-800">
            New capture
          </Link>
        </div>
      </aside>
    </div>
  );
}
