"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

export type CardPage = { id: string; label: string; content: ReactNode };

/**
 * Splits a long card into pages: swipe, arrows or dots. The card is only as tall as the page
 * on screen, so a short page doesn't leave a gap. One page renders on its own, without controls.
 */
export default function CardCarousel({ pages, label, accent = "teal" }: { pages: CardPage[]; label: string; accent?: "teal" | "indigo" }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [height, setHeight] = useState<number | null>(null);
  const current = Math.min(active, pages.length - 1);

  const goTo = useCallback((index: number) => {
    const track = trackRef.current;
    if (!track) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollTo({ left: index * track.clientWidth, behavior: reduced ? "auto" : "smooth" });
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setActive(Math.round(track.scrollLeft / Math.max(1, track.clientWidth))));
    };
    track.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      track.removeEventListener("scroll", onScroll);
    };
  }, [pages.length]);

  // Follow the visible page's height, including when its content changes.
  useEffect(() => {
    const page = trackRef.current?.children[current] as HTMLElement | undefined;
    if (!page) return;
    const observer = new ResizeObserver(() => setHeight(page.offsetHeight));
    observer.observe(page);
    return () => observer.disconnect();
  }, [current, pages.length]);

  if (pages.length <= 1) return <>{pages[0]?.content}</>;

  const color = accent === "indigo"
    ? { text: "text-indigo-900", on: "bg-indigo-600", off: "bg-indigo-200 hover:bg-indigo-300", arrow: "border-indigo-200 text-indigo-900 hover:bg-indigo-50" }
    : { text: "text-teal-900", on: "bg-teal-600", off: "bg-teal-200 hover:bg-teal-300", arrow: "border-teal-200 text-teal-900 hover:bg-teal-50" };
  const arrow = `flex h-9 w-9 items-center justify-center rounded-full border bg-white shadow-sm transition disabled:opacity-40 ${color.arrow}`;

  return (
    <div role="group" aria-roledescription="carousel" aria-label={label}>
      <div
        ref={trackRef}
        style={height === null ? undefined : { height }}
        className="flex snap-x snap-mandatory items-start overflow-x-auto overflow-y-hidden overscroll-x-contain transition-[height] duration-300 [scrollbar-width:none] motion-reduce:transition-none [&::-webkit-scrollbar]:hidden"
      >
        {pages.map((page, index) => (
          // Pages off screen are inert, so Tab doesn't land on buttons nobody can see.
          <div key={page.id} role="group" aria-roledescription="slide" aria-label={`${page.label}, ${index + 1} of ${pages.length}`} inert={index !== current} className="w-full shrink-0 snap-start px-0.5 pb-0.5">
            {page.content}
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <p aria-live="polite" className={`min-w-0 truncate text-xs font-medium ${color.text}`}>
          {pages[current].label} · {current + 1} of {pages.length}
        </p>
        <div className="flex shrink-0 items-center gap-3">
          <div className="hidden gap-1.5 sm:flex">
            {pages.map((page, index) => (
              <button
                key={page.id}
                type="button"
                onClick={() => goTo(index)}
                aria-label={`Show ${page.label}, page ${index + 1}`}
                aria-current={index === current ? "true" : undefined}
                className={`h-2 rounded-full transition-all ${index === current ? `w-5 ${color.on}` : `w-2 ${color.off}`}`}
              />
            ))}
          </div>
          <button type="button" onClick={() => goTo(current - 1)} disabled={current === 0} aria-label="Previous page" className={arrow}>
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 5-5 5 5 5" /></svg>
          </button>
          <button type="button" onClick={() => goTo(current + 1)} disabled={current === pages.length - 1} aria-label="Next page" className={arrow}>
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg>
          </button>
        </div>
      </div>
    </div>
  );
}

/** Text that starts at a few lines when it is long, with a button for the rest. */
export function ExpandableText({ text, className = "", longerThan = 240, lines = 3 }: { text: string; className?: string; longerThan?: number; lines?: 3 | 6 }) {
  const [open, setOpen] = useState(false);
  const long = text.length > longerThan;
  return (
    <div>
      <p className={`whitespace-pre-line text-sm leading-6 ${className} ${long && !open ? (lines === 6 ? "line-clamp-6" : "line-clamp-3") : ""}`}>{text}</p>
      {long ? (
        <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="mt-1 text-xs font-medium text-teal-800 hover:underline">
          {open ? "Show less" : "Read more"}
        </button>
      ) : null}
    </div>
  );
}
