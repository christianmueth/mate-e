"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { AutoplayToggle, clipDuration, DemoVideo, useAutoAdvance } from "@/components/Demo";
import type { DemoClip } from "@/components/demoClips";

export type CarouselSlide = {
  id: string;
  /** Short label for the tab above the carousel. */
  tab: string;
  title: string;
  /** What the visitor gains, in a few words. */
  benefit: string;
  /** One plain sentence on what the feature does. */
  detail: string;
  /** The screen recording of the real app shown beside it, and a description for screen readers. */
  clip: DemoClip;
  label: string;
};

/**
 * The About page's product tour: one slide per feature, with tabs, arrows, dots, swipe and
 * arrow keys. Every slide stays in the HTML (a scroll-snap track, not conditional rendering),
 * so each slide's H2 and text are there for search engines and screen readers.
 * It moves on by itself (pausing on hover, keyboard focus or the Pause button): the slide on
 * screen plays its recording of the real app, and the tour moves on once it has finished. Whatever
 * pauses the tour pauses the recording too, so the two stay in step.
 */
export default function ProductCarousel({ slides, label }: { slides: CarouselSlide[]; label: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  const goTo = useCallback((index: number) => {
    const track = trackRef.current;
    if (!track) return;
    const next = (index + slides.length) % slides.length;
    track.scrollTo({ left: next * track.clientWidth, behavior: "smooth" });
    setActive(next);
  }, [slides.length]);

  // Keep the dots and tabs in step when someone swipes or scrolls the track.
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
  }, []);

  const slideMs = clipDuration((slides[active] ?? slides[0]).clip);
  const auto = useAutoAdvance(active, () => goTo(active + 1), slideMs);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      goTo(active + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      goTo(active - 1);
    }
  }

  const arrow = "flex h-10 w-10 items-center justify-center rounded-full border border-teal-200 bg-white text-teal-900 shadow-sm transition hover:bg-teal-50";

  return (
    <section {...auto.bind} aria-roledescription="carousel" aria-label={label} onKeyDown={onKeyDown} className="mx-auto w-full max-w-6xl">
      <div className="mb-4 flex flex-wrap justify-center gap-2">
        {slides.map((slide, index) => (
          <button
            key={slide.id}
            type="button"
            onClick={() => goTo(index)}
            aria-controls={`slide-${slide.id}`}
            aria-current={active === index ? "true" : undefined}
            className={`rounded-full px-4 py-2 text-sm font-medium transition ${active === index ? "bg-teal-600 text-white shadow-sm" : "border border-teal-200 bg-white/90 text-teal-900 hover:bg-teal-50"}`}
          >
            {slide.tab}
          </button>
        ))}
      </div>

      <div className="ai-card overflow-hidden rounded-[2rem] border border-teal-100 bg-white shadow-[0_24px_80px_rgba(15,118,110,0.10)]">
        <div
          ref={trackRef}
          className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {slides.map((slide, index) => (
            <article
              key={slide.id}
              id={`slide-${slide.id}`}
              aria-roledescription="slide"
              aria-labelledby={slide.id}
              className="grid w-full shrink-0 grid-cols-1 scroll-mt-36 snap-start content-start gap-5 lg:content-center p-5 sm:p-8 lg:grid-cols-[1fr_2.4fr] lg:items-center lg:gap-10"
            >
              <div>
                <h2 id={slide.id} className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">{slide.title}</h2>
                <p className="mt-2 text-balance text-2xl font-semibold leading-tight tracking-tight text-teal-950 sm:text-3xl lg:text-4xl">{slide.benefit}</p>
                <p className="mt-3 text-sm leading-6 text-slate-700 sm:text-base sm:leading-7">{slide.detail}</p>
              </div>
              <div className="min-w-0"><DemoVideo clip={slide.clip} label={slide.label} active={index === active} playing={index === active && auto.running} /></div>
            </article>
          ))}
        </div>
      </div>

      <div className="mt-4 flex items-center justify-center gap-4">
        <button type="button" onClick={() => goTo(active - 1)} aria-label="Previous slide" className={arrow}>
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" d="M12.7 4.3a1 1 0 0 1 0 1.4L8.4 10l4.3 4.3a1 1 0 0 1-1.4 1.4l-5-5a1 1 0 0 1 0-1.4l5-5a1 1 0 0 1 1.4 0Z" clipRule="evenodd" /></svg>
        </button>
        <div className="flex gap-2">
          {slides.map((slide, index) => (
            <button
              key={slide.id}
              type="button"
              onClick={() => goTo(index)}
              aria-label={`Show slide ${index + 1}: ${slide.tab}`}
              className={`relative h-2.5 overflow-hidden rounded-full transition-all ${active === index ? "w-7 bg-teal-200" : "w-2.5 bg-teal-200 hover:bg-teal-300"}`}
            >
              {active === index ? (
                <span
                  key={active}
                  className={`absolute inset-0 rounded-full bg-teal-600 ${auto.stopped ? "" : "carousel-timer"}`}
                  style={{ "--duration": `${slideMs}ms`, animationPlayState: auto.running ? "running" : "paused" } as CSSProperties}
                />
              ) : null}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => goTo(active + 1)} aria-label="Next slide" className={arrow}>
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" d="M7.3 15.7a1 1 0 0 1 0-1.4L11.6 10 7.3 5.7a1 1 0 0 1 1.4-1.4l5 5a1 1 0 0 1 0 1.4l-5 5a1 1 0 0 1-1.4 0Z" clipRule="evenodd" /></svg>
        </button>
        <AutoplayToggle stopped={auto.stopped} onToggle={auto.toggle} className="shadow-sm" />
      </div>
    </section>
  );
}
