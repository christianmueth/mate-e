"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

type Node = { top: number; lit: boolean; label: string };

/**
 * A long list shown in a fixed height, with controls that are easy to use: a wide glowing scrollbar
 * to drag (or click the track to jump), up and down buttons, a node per item that lights while the
 * item is on screen (click to jump to it), and a footer to see what's below or open the whole list.
 * The wheel scrolls the list and then carries on to the page. Items are the elements marked
 * data-scroll-item, labelled by data-scroll-label. A short list renders as it is.
 */
export default function AiScrollList({ children, maxHeight = "34rem", noun = ["item", "items"], label }: {
  children: ReactNode;
  maxHeight?: string;
  noun?: [string, string];
  label: string;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; top: number } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const [thumb, setThumb] = useState({ top: 0, height: 100 });
  const [edges, setEdges] = useState({ top: true, end: false });
  const [nodes, setNodes] = useState<Node[]>([]);
  const [below, setBelow] = useState(0);
  const [dragging, setDragging] = useState(false);

  const measure = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const { scrollTop, scrollHeight, clientHeight } = scroller;
    const items = [...scroller.querySelectorAll<HTMLElement>("[data-scroll-item]")];
    const long = scrollHeight > clientHeight + 4;
    setOverflow(long);
    if (!long) {
      setNodes(items.map((item) => ({ top: 0, lit: true, label: item.dataset.scrollLabel ?? "" })));
      return;
    }
    setThumb({ top: (scrollTop / scrollHeight) * 100, height: (clientHeight / scrollHeight) * 100 });
    setEdges({ top: scrollTop < 4, end: scrollTop + clientHeight >= scrollHeight - 4 });
    const viewEnd = scrollTop + clientHeight;
    let hidden = 0;
    setNodes(items.map((item) => {
      const top = item.offsetTop;
      const end = top + item.offsetHeight;
      if (top >= viewEnd - 8) hidden += 1;
      return { top: ((top + Math.min(item.offsetHeight, 40) / 2) / scrollHeight) * 100, lit: end > scrollTop + 8 && top < viewEnd - 8, label: item.dataset.scrollLabel ?? "" };
    }));
    setBelow(hidden);
  }, []);

  useEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    schedule();
    scroller.addEventListener("scroll", schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(scroller);
    observer.observe(content);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", schedule);
      observer.disconnect();
    };
  }, [measure, expanded]);

  const smooth = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth") as ScrollBehavior;
  const jumpTo = (index: number) => {
    const scroller = scrollerRef.current;
    const item = scroller?.querySelectorAll<HTMLElement>("[data-scroll-item]")[index];
    if (scroller && item) scroller.scrollTo({ top: item.offsetTop - 8, behavior: smooth() });
  };
  const step = (direction: 1 | -1) => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollBy({ top: direction * scroller.clientHeight * 0.75, behavior: smooth() });
  };

  // Drag the thumb: the list follows the pointer.
  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, top: scroller.scrollTop };
    setDragging(true);
  };
  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const scroller = scrollerRef.current;
    const track = trackRef.current;
    if (!drag.current || !scroller || !track) return;
    const ratio = scroller.scrollHeight / track.clientHeight;
    scroller.scrollTop = drag.current.top + (event.clientY - drag.current.y) * ratio;
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };
  // Click the track: jump so that spot is in the middle of the view.
  const clickTrack = (event: ReactPointerEvent<HTMLDivElement>) => {
    const scroller = scrollerRef.current;
    const track = trackRef.current;
    if (!scroller || !track || event.target !== track) return;
    const share = (event.clientY - track.getBoundingClientRect().top) / track.clientHeight;
    scroller.scrollTo({ top: share * scroller.scrollHeight - scroller.clientHeight / 2, behavior: smooth() });
  };

  const fade = overflow && !expanded
    ? `linear-gradient(to bottom, ${edges.top ? "#000" : "transparent"} 0, #000 24px, #000 calc(100% - 28px), ${edges.end ? "#000" : "transparent"} 100%)`
    : undefined;
  const arrow = "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-white text-teal-800 shadow-sm transition hover:border-teal-400 hover:bg-teal-50 disabled:opacity-35 disabled:hover:bg-white";
  const showFooter = (overflow && !expanded) || expanded;

  return (
    <div>
      <div className="relative -mx-3">
        <div
          ref={scrollerRef}
          role="region"
          aria-label={label}
          tabIndex={overflow ? 0 : undefined}
          style={{ maxHeight: expanded ? undefined : maxHeight, maskImage: fade, WebkitMaskImage: fade }}
          className={`overflow-y-auto overflow-x-hidden px-3 [scrollbar-width:none] focus-visible:outline-2 focus-visible:outline-teal-500 [&::-webkit-scrollbar]:hidden ${overflow && !expanded ? "pr-10 sm:pr-12" : ""}`}
        >
          <div ref={contentRef}>{children}</div>
        </div>

        {overflow && !expanded ? (
          <div className="absolute bottom-1 right-1.5 top-1 flex w-8 flex-col items-center gap-1.5">
            <button type="button" onClick={() => step(-1)} disabled={edges.top} aria-label={`Scroll up through your ${noun[1]}`} className={arrow}>
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 10 4-4 4 4" /></svg>
            </button>
            {/* The track: click to jump, drag the glowing thumb, nodes for each item. */}
            <div ref={trackRef} onPointerDown={clickTrack} className="relative w-full flex-1 cursor-pointer">
              <div className="pointer-events-none absolute inset-y-0 left-1/2 w-2 -translate-x-1/2 rounded-full bg-gradient-to-b from-teal-50 via-slate-100 to-indigo-50 shadow-[inset_0_0_0_1px_rgba(148,163,184,0.25)]" />
              <div
                role="presentation"
                onPointerDown={startDrag}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                title="Drag to scroll"
                className={`ai-rail-thumb absolute left-1/2 w-2.5 -translate-x-1/2 cursor-grab touch-none rounded-full hover:w-3.5 ${dragging ? "w-3.5 cursor-grabbing" : "transition-[top,width] duration-150 ease-out"}`}
                style={{ top: `${thumb.top}%`, height: `${Math.max(thumb.height, 10)}%` }}
              />
              {nodes.map((node, index) => (
                <button
                  key={index}
                  type="button"
                  tabIndex={-1}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => jumpTo(index)}
                  title={node.label}
                  aria-label={`Go to ${node.label}`}
                  className="group absolute -left-1 flex h-4 w-4 -translate-y-1/2 items-center justify-center"
                  style={{ top: `${node.top}%` }}
                >
                  <span className={`block rounded-full transition-all duration-300 ${node.lit ? "h-2 w-2 bg-teal-500 shadow-[0_0_0_3px_rgba(20,184,166,0.18),0_0_8px_rgba(20,184,166,0.7)]" : "h-1.5 w-1.5 bg-slate-300 group-hover:bg-indigo-400"}`} />
                </button>
              ))}
            </div>
            <button type="button" onClick={() => step(1)} disabled={edges.end} aria-label={`Scroll down through your ${noun[1]}`} className={arrow}>
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
            </button>
          </div>
        ) : null}
      </div>

      {showFooter ? (
        <div className="mt-2 flex items-center justify-between gap-3 border-t border-slate-100 pt-2.5">
          {expanded ? (
            <span className="text-xs text-slate-500">All {nodes.length} {noun[1]}</span>
          ) : below > 0 ? (
            <button type="button" onClick={() => step(1)} className="ai-more-pill relative flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold text-teal-900">
              <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 3v10m-4-4 4 4 4-4" /></svg>
              {below} more below
            </button>
          ) : (
            <span className="text-xs text-slate-500">End of your {noun[1]}</span>
          )}
          <button
            type="button"
            onClick={() => {
              setExpanded((value) => !value);
              if (expanded) scrollerRef.current?.closest("section")?.scrollIntoView({ block: "start", behavior: smooth() });
            }}
            aria-expanded={expanded}
            className="whitespace-nowrap rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-900"
          >
            {expanded ? "Show fewer" : `Show all ${nodes.length}`}
          </button>
        </div>
      ) : null}
    </div>
  );
}
