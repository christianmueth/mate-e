"use client";

import { useEffect, useRef, useState } from "react";
import SlideView from "@/components/SlideView";
import { deckStyle, SLIDE_H, SLIDE_W, type Presentation } from "@/lib/presentationContent";

/**
 * Presenting, as PowerPoint's Slide Show: the slides fill the screen, hidden ones skipped. Next:
 * click, Space, Enter, → ↓ or Page Down; back: ← ↑, Backspace or Page Up; a number then Enter
 * goes to that slide; B or W blanks the screen black or white; Esc ends the show.
 */
export default function SlideShow({ presentation, start, onClose }: { presentation: Presentation; start: number; onClose: (last: number) => void }) {
  const shown = presentation.slides.map((slide, at) => ({ slide, at })).filter(({ slide }) => !slide.hidden);
  const first = Math.max(0, shown.findIndex(({ at }) => at >= start));
  const [position, setPosition] = useState(first);
  const [blank, setBlank] = useState<"black" | "white" | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const typed = useRef("");
  const rootRef = useRef<HTMLDivElement>(null);
  const theme = deckStyle(presentation);
  const ended = position >= shown.length;
  const current = shown[Math.min(position, shown.length - 1)];

  useEffect(() => {
    const root = rootRef.current;
    root?.focus();
    root?.requestFullscreen?.().catch(() => undefined);
    const measure = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    measure();
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  // Leaving full screen with the browser's own Esc ends the show too.
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) onClose(current?.at ?? start); };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [current, onClose, start]);

  const go = (next: number) => { setBlank(null); setPosition(Math.max(0, Math.min(shown.length, next))); };

  const width = Math.min(size.w, (size.h * SLIDE_W) / SLIDE_H);
  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Slide show"
      className="fixed inset-0 z-[200] flex cursor-pointer items-center justify-center bg-black outline-none"
      onClick={() => (ended ? onClose(current?.at ?? start) : go(position + 1))}
      onContextMenu={(event) => { event.preventDefault(); go(position - 1); }}
      onKeyDown={(event) => {
        const key = event.key;
        if (key === "Escape") { event.preventDefault(); onClose(current?.at ?? start); return; }
        if (/^\d$/.test(key)) { typed.current = (typed.current + key).slice(-3); return; }
        if (key === "Enter" && typed.current) { const number = Number(typed.current); typed.current = ""; const to = shown.findIndex(({ at }) => at === number - 1); if (to >= 0) go(to); return; }
        typed.current = "";
        if ([" ", "Enter", "ArrowRight", "ArrowDown", "PageDown", "n", "N"].includes(key)) { event.preventDefault(); if (ended) onClose(current?.at ?? start); else go(position + 1); }
        else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p", "P"].includes(key)) { event.preventDefault(); go(position - 1); }
        else if (key === "Home") go(0);
        else if (key === "End") go(shown.length - 1);
        else if (key === "b" || key === "B" || key === ".") setBlank((value) => (value === "black" ? null : "black"));
        else if (key === "w" || key === "W" || key === ",") setBlank((value) => (value === "white" ? null : "white"));
      }}
    >
      {ended || !current ? (
        <p className="text-sm text-white/80">End of slide show. Click or press Esc to exit.</p>
      ) : blank ? (
        <div className={`absolute inset-0 ${blank === "white" ? "bg-white" : "bg-black"}`} />
      ) : (
        <div style={{ width }} aria-live="polite">
          <SlideView slide={current.slide} theme={theme} index={current.at} />
        </div>
      )}
      <p className="pointer-events-none absolute bottom-3 right-4 text-xs text-white/40">{ended ? "" : `${position + 1} / ${shown.length}`}</p>
    </div>
  );
}
