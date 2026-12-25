"use client";

import { useEffect, useRef, useState } from "react";
import { DEMO_CLIPS, type DemoClip } from "@/components/demoClips";

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How long a carousel should stay on a clip: the whole recording, then a moment on its last frame. */
export function clipDuration(clip: DemoClip) {
  return Math.max(3000, Math.round(DEMO_CLIPS[clip].seconds * 1000) + 1600);
}

/**
 * A screen recording of the real Mate-E app (made from the app's own components with sample
 * data), in a light browser frame. `active` is its slide being on screen: each time it becomes
 * active the recording starts over. `playing` plays and pauses it in place, so it stays in step
 * with whatever is timing it (a carousel pauses both on hover, focus or its Pause button).
 * When it isn't active, and before it first plays, it shows the recording's last frame.
 */
export function DemoVideo({ clip, label, active = true, playing, loop = false }: { clip: DemoClip; label: string; active?: boolean; playing: boolean; loop?: boolean }) {
  const info = DEMO_CLIPS[clip];
  const ref = useRef<HTMLVideoElement>(null);
  // Start from the beginning the next time it plays (set each time the slide comes up).
  const fresh = useRef(true);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (active) {
      fresh.current = true;
      return;
    }
    // Off screen: rest on the final frame, like the poster.
    video.pause();
    if (Number.isFinite(video.duration) && video.duration > 0) video.currentTime = video.duration;
  }, [active]);

  useEffect(() => {
    const video = ref.current;
    if (!video || !active) return;
    if (!playing) {
      video.pause();
      return;
    }
    // React doesn't always set the muted attribute, and browsers only autoplay muted video.
    video.muted = true;
    if (fresh.current) {
      fresh.current = false;
      video.currentTime = 0;
    }
    video.play().catch(() => {});
  }, [active, playing]);

  return (
    <figure className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_18px_50px_rgba(15,118,110,0.14)]">
      <div aria-hidden="true" className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/90 px-3 py-2">
        <span className="flex gap-1">
          <span className="h-2 w-2 rounded-full bg-slate-300" />
          <span className="h-2 w-2 rounded-full bg-slate-300" />
          <span className="h-2 w-2 rounded-full bg-slate-300" />
        </span>
        <span className="mx-auto truncate rounded-md bg-white px-3 py-0.5 text-[11px] text-slate-500 ring-1 ring-slate-200">{info.url}</span>
      </div>
      <video
        ref={ref}
        muted
        playsInline
        loop={loop}
        preload="none"
        poster={`/demos/${clip}.jpg`}
        width={info.width}
        height={info.height}
        aria-label={label}
        className="block h-auto w-full bg-white"
      >
        <source src={`/demos/${clip}.mp4`} type="video/mp4" />
      </video>
    </figure>
  );
}

/**
 * A recording that plays on a loop while it is on screen, with a Pause/Play button (moving
 * content longer than five seconds must be stoppable). Pointing at it pauses it where it is.
 * Starts paused for reduced motion.
 */
export function LoopingDemo({ clip, label }: { clip: DemoClip; label: string }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [stopped, setStopped] = useState<boolean | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.4 });
    observer.observe(root);
    const reduce = window.setTimeout(() => setStopped((current) => current ?? reducedMotion()), 0);
    return () => {
      observer.disconnect();
      window.clearTimeout(reduce);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="relative"
      onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(true); }}
      onPointerLeave={() => setHovered(false)}
    >
      <DemoVideo clip={clip} label={label} playing={inView && stopped === false && !hovered} loop />
      <AutoplayToggle
        stopped={stopped !== false}
        onToggle={() => setStopped((current) => current === false)}
        label="video"
        className="absolute bottom-3 right-3 shadow-sm"
      />
    </div>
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
export function AutoplayToggle({ stopped, onToggle, className = "", label = "tour" }: { stopped: boolean; onToggle: () => void; className?: string; label?: "tour" | "video" }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label === "video" ? (stopped ? "Play the video" : "Pause the video") : stopped ? "Play the tour automatically" : "Pause the automatic tour"}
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
