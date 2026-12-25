"use client";

import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

const DemoContext = createContext({ playing: false, speed: 1 });

/**
 * Plays the product preview inside it as if someone were using the page: while `playing`, the
 * preview's demo-* classes animate (see globals.css) and its DemoCursor moves. Turning `playing`
 * off and on again replays it from the start. When not playing, the final state shows.
 * `speed` scales every time in the preview (0.5 plays it twice as fast).
 */
export function DemoStage({ playing, speed = 1, className = "", children }: { playing: boolean; speed?: number; className?: string; children: ReactNode }) {
  return (
    <DemoContext.Provider value={{ playing, speed }}>
      <div className={`${className} ${playing ? "demo-play" : ""}`} style={{ "--speed": speed } as CSSProperties}>{children}</div>
    </DemoContext.Provider>
  );
}

export type CursorStop = { at: number; target: string; click?: boolean };

/**
 * A pointer that moves to each target (an element with data-demo="name" in the same frame) at
 * its time in seconds, and clicks where asked. Hidden unless its DemoStage is playing.
 */
export function DemoCursor({ stops }: { stops: CursorStop[] }) {
  const { playing, speed } = useContext(DemoContext);
  const ref = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<{ x: number; y: number; click: boolean; shown: boolean }>({ x: 0, y: 0, click: false, shown: false });
  const key = JSON.stringify(stops);

  useEffect(() => {
    if (!playing || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const reset = window.setTimeout(() => setState((current) => ({ ...current, shown: false, click: false })), 0);
      return () => window.clearTimeout(reset);
    }
    const list = JSON.parse(key) as CursorStop[];
    const timers: number[] = [];
    const host = () => ref.current?.parentElement ?? null;
    // Rects are in screen pixels; the cursor moves in the frame's own pixels (it may be zoomed).
    const scaleOf = (element: HTMLElement) => element.getBoundingClientRect().width / Math.max(1, element.offsetWidth) || 1;
    timers.push(window.setTimeout(() => {
      const frame = host();
      if (!frame) return;
      setState({ x: frame.offsetWidth * 0.82, y: frame.offsetHeight * 0.92, click: false, shown: true });
    }, 50));
    for (const stop of list) {
      timers.push(window.setTimeout(() => {
        const frame = host();
        const target = frame?.querySelector<HTMLElement>(`[data-demo="${stop.target}"]`);
        if (!frame || !target || !target.offsetWidth) return;
        const scale = scaleOf(frame);
        const box = frame.getBoundingClientRect();
        const spot = target.getBoundingClientRect();
        const x = (spot.left - box.left + Math.min(spot.width * 0.55, spot.width - 4)) / scale;
        const y = (spot.top - box.top + spot.height * 0.6) / scale;
        setState({ x, y, click: false, shown: true });
        if (stop.click) {
          timers.push(window.setTimeout(() => setState((current) => ({ ...current, click: true })), 720 * speed));
          timers.push(window.setTimeout(() => setState((current) => ({ ...current, click: false })), 720 * speed + 280));
        }
      }, stop.at * 1000 * speed));
    }
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [playing, key, speed]);

  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-click={state.click}
      className="demo-cursor pointer-events-none absolute left-0 top-0 z-20"
      style={{ transform: `translate(${state.x}px, ${state.y}px)`, opacity: state.shown ? 1 : 0, transitionDuration: `${0.7 * speed}s, 0.3s` }}
    >
      <span className="demo-ripple absolute -left-2.5 -top-2.5 h-5 w-5 rounded-full bg-teal-400/60" style={{ opacity: 0 }} />
      <svg viewBox="0 0 20 20" className="relative h-4 w-4 drop-shadow-[0_1px_2px_rgba(15,23,42,0.35)]">
        <path d="M3 2l12.5 7.2-5.4 1.3 3 5.7-2.3 1.2-3-5.8L3.6 15.6Z" fill="#0f172a" stroke="#fff" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/**
 * Moves a carousel on by itself every `duration` ms while it is on screen, the tab is visible,
 * and no one is pointing at it or using its controls. Manual moves restart the wait. Starts
 * paused for people who ask for reduced motion; `toggle` pauses and resumes.
 */
export function useAutoAdvance(active: number, next: () => void, duration: number) {
  const rootRef = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [stopped, setStopped] = useState<boolean | null>(null);
  const remaining = useRef(duration);
  const nextRef = useRef(next);
  useEffect(() => {
    nextRef.current = next;
  });

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.35 });
    observer.observe(root);
    const onVisibility = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    const reduce = window.setTimeout(() => setStopped((current) => current ?? window.matchMedia("(prefers-reduced-motion: reduce)").matches), 0);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearTimeout(reduce);
    };
  }, []);

  // A new slide gets the full wait.
  useEffect(() => {
    remaining.current = duration;
  }, [active, duration]);

  const running = inView && !hovered && !focused && !hidden && stopped === false;
  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const timer = window.setTimeout(() => {
      remaining.current = duration;
      nextRef.current();
    }, remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started));
    };
  }, [running, active, duration]);

  const bind = {
    ref: rootRef,
    onPointerEnter: (event: { pointerType: string }) => { if (event.pointerType === "mouse") setHovered(true); },
    onPointerLeave: () => setHovered(false),
    // Only keyboard focus pauses; a click on a control shouldn't stop the tour.
    onFocus: (event: { target: EventTarget }) => { if ((event.target as HTMLElement).matches?.(":focus-visible")) setFocused(true); },
    onBlur: (event: { currentTarget: EventTarget; relatedTarget: EventTarget | null }) => {
      if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) setFocused(false);
    },
  };
  return {
    bind,
    inView,
    running,
    stopped: stopped === true,
    toggle: () => setStopped((current) => !current),
  };
}

/** Pause/Play for a self-moving carousel (people must be able to stop moving content). */
export function AutoplayToggle({ stopped, onToggle, className = "" }: { stopped: boolean; onToggle: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={stopped ? "Play the tour automatically" : "Pause the automatic tour"}
      title={stopped ? "Play" : "Pause"}
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-white text-teal-900 transition hover:bg-teal-50 ${className}`}
    >
      {stopped ? (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true"><path d="M6 4.5v11a.75.75 0 0 0 1.14.64l9-5.5a.75.75 0 0 0 0-1.28l-9-5.5A.75.75 0 0 0 6 4.5Z" /></svg>
      ) : (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true"><path d="M5.5 4h3v12h-3zM11.5 4h3v12h-3z" /></svg>
      )}
    </button>
  );
}
