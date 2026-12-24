"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

type Node = { top: number; lit: boolean; label: string };

/**
 * A list that scrolls inside a fixed height once it is long, with a "signal rail" beside it: one
 * node per item that lights up while the item is on screen (click to jump to it), a glowing marker
 * for where you are, soft fades at the edges and a pill for how many items are still below.
 * Items are the direct elements marked data-scroll-item, labelled by data-scroll-label.
 * A short list renders as it is, with none of this.
 */
export default function AiScrollList({ children, maxHeight = "30rem", noun = ["item", "items"], label }: {
  children: ReactNode;
  maxHeight?: string;
  noun?: [string, string];
  label: string;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [thumb, setThumb] = useState({ top: 0, height: 100 });
  const [edges, setEdges] = useState({ top: true, end: false });
  const [nodes, setNodes] = useState<Node[]>([]);
  const [below, setBelow] = useState(0);

  const measure = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const { scrollTop, scrollHeight, clientHeight } = scroller;
    const long = scrollHeight > clientHeight + 4;
    setOverflow(long);
    if (!long) return;
    setThumb({ top: (scrollTop / scrollHeight) * 100, height: (clientHeight / scrollHeight) * 100 });
    setEdges({ top: scrollTop < 4, end: scrollTop + clientHeight >= scrollHeight - 4 });
    const items = [...scroller.querySelectorAll<HTMLElement>("[data-scroll-item]")];
    const viewTop = scrollTop;
    const viewEnd = scrollTop + clientHeight;
    let hidden = 0;
    setNodes(items.map((item) => {
      const top = item.offsetTop;
      const end = top + item.offsetHeight;
      if (top >= viewEnd - 8) hidden += 1;
      return { top: ((top + Math.min(item.offsetHeight, 40) / 2) / scrollHeight) * 100, lit: end > viewTop + 8 && top < viewEnd - 8, label: item.dataset.scrollLabel ?? "" };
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
  }, [measure]);

  const smooth = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth") as ScrollBehavior;
  const jumpTo = (index: number) => {
    const scroller = scrollerRef.current;
    const item = scroller?.querySelectorAll<HTMLElement>("[data-scroll-item]")[index];
    if (scroller && item) scroller.scrollTo({ top: item.offsetTop - 8, behavior: smooth() });
  };
  const more = () => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollBy({ top: scroller.clientHeight * 0.8, behavior: smooth() });
  };

  const fade = overflow
    ? `linear-gradient(to bottom, ${edges.top ? "#000" : "transparent"} 0, #000 28px, #000 calc(100% - 36px), ${edges.end ? "#000" : "transparent"} 100%)`
    : undefined;

  return (
    <div className="relative -mx-3">
      <div
        ref={scrollerRef}
        role="region"
        aria-label={label}
        tabIndex={overflow ? 0 : undefined}
        style={{ maxHeight, maskImage: fade, WebkitMaskImage: fade }}
        className={`overflow-y-auto overflow-x-hidden overscroll-contain px-3 [scrollbar-width:none] focus-visible:outline-2 focus-visible:outline-teal-500 [&::-webkit-scrollbar]:hidden ${overflow ? "pr-6 sm:pr-8" : ""}`}
      >
        <div ref={contentRef}>{children}</div>
      </div>

      {overflow ? (
        <>
          {/* The signal rail: where you are, and a node per item. */}
          <div className="absolute bottom-3 right-1 top-3 w-4 sm:right-2">
            <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-gradient-to-b from-teal-100 via-slate-200 to-indigo-100" />
            <div
              aria-hidden="true"
              className="ai-rail-thumb absolute left-1/2 w-1 -translate-x-1/2 rounded-full transition-[top,height] duration-150 ease-out motion-reduce:transition-none"
              style={{ top: `${thumb.top}%`, height: `${Math.max(thumb.height, 6)}%` }}
            />
            {nodes.map((node, index) => (
              <button
                key={index}
                type="button"
                tabIndex={-1}
                onClick={() => jumpTo(index)}
                title={node.label}
                aria-label={`Go to ${node.label}`}
                className="group absolute left-1/2 flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                style={{ top: `${node.top}%` }}
              >
                <span className={`block rounded-full transition-all duration-300 ${node.lit ? "h-2 w-2 bg-teal-500 shadow-[0_0_0_3px_rgba(20,184,166,0.18),0_0_10px_rgba(20,184,166,0.7)]" : "h-1.5 w-1.5 bg-slate-300 group-hover:bg-indigo-400"}`} />
              </button>
            ))}
          </div>

          {below > 0 && !edges.end ? (
            <button
              type="button"
              onClick={more}
              className="ai-more-pill absolute bottom-1 left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-semibold text-teal-900 shadow-sm"
            >
              <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 3v10m-4-4 4 4 4-4" /></svg>
              {below} more {below === 1 ? noun[0] : noun[1]}
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
