"use client";

import { useEffect, useRef, useState } from "react";
import { presentationHref } from "@/lib/routes";

type DeckSummary = { id: string; slug: string | null; title: string; createdAt: string; preview: string };

/**
 * The editor's presentation switcher: a button beside the title that opens a searchable list of
 * the project's other presentations, plus "New presentation". Changes are saved before it leaves.
 */
export default function DeckSwitcher({ currentId, beforeLeave }: { currentId: string; beforeLeave: () => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [decks, setDecks] = useState<DeckSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [leaving, setLeaving] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setFailed(false);
    void fetch("/api/presentations", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { ok?: boolean; captures?: DeckSummary[] }) => {
        if (cancelled) return;
        if (data?.ok) setDecks(data.captures ?? []);
        else setFailed(true);
      })
      .catch(() => !cancelled && setFailed(true));
    window.setTimeout(() => search.current?.focus(), 0);
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      cancelled = true;
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  async function leave(id: string, href: string) {
    setLeaving(id);
    // Unsaved edits go first; a full page load so the editor starts fresh on the other deck.
    await beforeLeave().catch(() => false);
    window.location.assign(href);
  }

  const words = query.trim().toLowerCase();
  const shown = (decks ?? []).filter((deck) => !words || `${deck.title} ${deck.preview}`.toLowerCase().includes(words));

  return (
    <div ref={root} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Switch to another presentation"
        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950"
      >
        <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="13" height="10" rx="1.5" /><path d="M8 18h11a2 2 0 0 0 2-2V8" /></svg>
        <span className="hidden sm:inline">Presentations</span>
        <svg viewBox="0 0 24 24" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open ? (
        <div role="dialog" aria-label="Your presentations" className="absolute left-0 top-full z-[80] mt-1.5 w-[min(24rem,calc(100vw-1.5rem))] rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
          <input
            ref={search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search presentations"
            aria-label="Search presentations"
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-sky-500"
          />
          <ul className="mt-2 max-h-[min(22rem,60dvh)] overflow-y-auto">
            {decks === null && !failed ? <li className="px-3 py-2 text-sm text-slate-500">Loading…</li> : null}
            {failed ? <li className="px-3 py-2 text-sm text-rose-700">Couldn&apos;t load your presentations.</li> : null}
            {decks && !shown.length ? <li className="px-3 py-2 text-sm text-slate-500">{words ? "No presentation matches that." : "No other presentations yet."}</li> : null}
            {shown.map((deck) => {
              const here = deck.id === currentId;
              return (
                <li key={deck.id}>
                  <button
                    type="button"
                    disabled={here || leaving !== null}
                    aria-current={here ? "page" : undefined}
                    onClick={() => void leave(deck.id, presentationHref(deck.id, deck.slug))}
                    className={`block w-full rounded-lg px-3 py-2 text-left ${here ? "bg-sky-50" : "hover:bg-slate-50"} disabled:cursor-default`}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-medium text-slate-950">{deck.title || "Untitled presentation"}</span>
                      <span className="shrink-0 text-[11px] text-slate-500">{here ? "Open now" : leaving === deck.id ? "Opening…" : new Date(deck.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                    </span>
                    <span className="block truncate text-xs text-slate-500">{deck.preview}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            disabled={leaving !== null}
            onClick={() => void leave("new", "/capture?make=presentation")}
            className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-slate-100 px-3 py-2 text-left text-sm font-medium text-sky-800 hover:bg-sky-50"
          >
            <span aria-hidden="true" className="text-base leading-none">+</span> New presentation
          </button>
        </div>
      ) : null}
    </div>
  );
}
