"use client";

import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { AutoplayToggle, clipDuration, DemoVideo, useAutoAdvance } from "@/components/Demo";
import type { DemoClip } from "@/components/demoClips";

/** `clip` is the screen recording shown beside the step; `label` describes it for screen readers. */
export type WorkflowStep = { id: string; title: string; text: string; clip: DemoClip; label: string };
export type WorkflowPhase = { id: string; name: string; purpose: string; icon: string; steps: WorkflowStep[] };

/**
 * The homepage's Do -> Plan -> Capture tour. A progress bar on top shows the three pages and
 * where you are; below it one step at a time fades in, with a button that names the next step.
 * Every step stays in the page (inactive ones are hidden from view and from assistive tech),
 * so all the text is there for search engines. Arrow keys and swipes move between steps.
 * It moves on by itself (pausing on hover, keyboard focus or the Pause button): each step plays
 * its recording of the real app, and the tour moves on once the recording has finished. Whatever
 * pauses the tour pauses the recording too, so the two stay in step.
 */
export default function WorkflowCarousel({ phases }: { phases: WorkflowPhase[] }) {
  const steps = phases.flatMap((phase) => phase.steps.map((step) => ({ ...step, phase })));
  const firstOf = (phaseId: string) => steps.findIndex((step) => step.phase.id === phaseId);
  const [active, setActive] = useState(0);
  const swipeFrom = useRef<number | null>(null);
  const go = (index: number) => setActive((index + steps.length) % steps.length);
  const current = steps[active];
  const last = active === steps.length - 1;
  const stepMs = clipDuration(current.clip);
  const auto = useAutoAdvance(active, () => go(active + 1), stepMs);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowRight") go(active + 1);
    else if (event.key === "ArrowLeft") go(active - 1);
    else return;
    event.preventDefault();
  }
  function onPointerUp(event: PointerEvent) {
    if (swipeFrom.current === null) return;
    const moved = event.clientX - swipeFrom.current;
    swipeFrom.current = null;
    if (Math.abs(moved) > 50) go(active + (moved < 0 ? 1 : -1));
  }

  return (
    <section {...auto.bind} aria-roledescription="carousel" aria-label="How Mate-E works, step by step" onKeyDown={onKeyDown} className="mx-auto w-full max-w-6xl">
      {/* Where you are: the three pages, each with a segment per step. */}
      <ol className="grid grid-cols-3 gap-2 sm:gap-5">
        {phases.map((phase) => {
          const start = firstOf(phase.id);
          const here = current.phase.id === phase.id;
          const done = start + phase.steps.length <= active;
          return (
            <li key={phase.id} className="min-w-0">
              <button
                type="button"
                onClick={() => go(start)}
                aria-current={here ? "step" : undefined}
                className="flex w-full items-center gap-2.5 rounded-2xl p-1.5 text-left transition hover:bg-white/70 sm:gap-3"
              >
                <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors sm:h-11 sm:w-11 ${here || done ? "bg-gradient-to-br from-teal-600 to-indigo-500 text-white shadow-md" : "border border-teal-200 bg-white text-teal-700"}`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5"><path d={phase.icon} /></svg>
                </span>
                <span className="min-w-0">
                  <span className={`block text-base font-semibold leading-tight sm:text-lg ${here ? "text-teal-950" : "text-teal-900/70"}`}>{phase.name}</span>
                  <span className="hidden truncate text-xs text-slate-500 sm:block">{phase.purpose}</span>
                </span>
              </button>
              <div className="mt-2 flex gap-1 px-1.5">
                {phase.steps.map((step, offset) => {
                  const index = start + offset;
                  return (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => go(index)}
                      aria-label={`Step ${index + 1}: ${step.title}`}
                      aria-current={index === active ? "true" : undefined}
                      className="group flex-1 py-2"
                    >
                      <span className={`relative block h-1.5 overflow-hidden rounded-full transition-colors duration-300 ${index < active ? "bg-gradient-to-r from-teal-500 to-indigo-500" : "bg-teal-100 group-hover:bg-teal-200"}`}>
                        {index === active ? (
                          auto.stopped ? (
                            <span className="absolute inset-0 rounded-full bg-gradient-to-r from-teal-500 to-indigo-500" />
                          ) : (
                            <span
                              key={active}
                              className="carousel-timer absolute inset-0 rounded-full bg-gradient-to-r from-teal-500 to-indigo-500"
                              style={{ "--duration": `${stepMs}ms`, animationPlayState: auto.running ? "running" : "paused" } as CSSProperties}
                            />
                          )
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ol>

      <div
        className="ai-card mt-3 overflow-hidden rounded-[2rem] border border-teal-100 bg-white shadow-[0_24px_80px_rgba(15,118,110,0.10)]"
        onPointerDown={(event) => { if (event.pointerType !== "mouse") swipeFrom.current = event.clientX; }}
        onPointerUp={onPointerUp}
      >
        {/* All steps share one cell, so the card keeps the height of the tallest and never jumps. */}
        <div className="grid">
          {steps.map((step, index) => {
            const shown = index === active;
            return (
              <article
                key={step.id}
                id={`workflow-${step.id}`}
                aria-roledescription="slide"
                aria-label={`Step ${index + 1} of ${steps.length}: ${step.title}`}
                aria-hidden={!shown}
                inert={!shown}
                className={`col-start-1 row-start-1 grid grid-cols-1 content-center gap-5 p-5 transition duration-500 ease-out motion-reduce:transition-none sm:p-8 lg:grid-cols-[1fr_1.75fr] lg:items-center lg:gap-10 ${shown ? "translate-x-0 opacity-100" : "pointer-events-none translate-x-4 opacity-0"}`}
              >
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">
                    Step {index + 1} of {steps.length} <span aria-hidden="true" className="text-teal-300">·</span> {step.phase.name}
                  </p>
                  <h3 className="mt-2 text-balance text-2xl font-semibold leading-tight tracking-tight text-teal-950 sm:text-3xl">{step.title}</h3>
                  <p className="mt-3 text-base leading-7 text-slate-700">{step.text}</p>
                </div>
                <div className="min-w-0"><DemoVideo clip={step.clip} label={step.label} active={shown} playing={shown && auto.running} /></div>
              </article>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-teal-50 bg-teal-50/40 px-4 py-3 sm:px-8">
          <span className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => go(active - 1)}
            aria-label="Previous step"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-white text-teal-900 transition hover:bg-teal-50"
          >
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" d="M12.700 4.300a1 1 0 0 1 0 1.400L8.400 10l4.300 4.300a1 1 0 0 1-1.400 1.400l-5-5a1 1 0 0 1 0-1.400l5-5a1 1 0 0 1 1.400 0Z" clipRule="evenodd" /></svg>
          </button>
          <AutoplayToggle stopped={auto.stopped} onToggle={auto.toggle} />
          </span>
          <button
            type="button"
            onClick={() => go(active + 1)}
            className="flex min-w-0 items-center gap-2 rounded-full bg-teal-600 py-2.5 pl-5 pr-4 text-sm font-medium text-white shadow-sm transition hover:bg-teal-700"
          >
            <span className="truncate">{last ? "Start again" : <><span className="hidden sm:inline">Next: </span>{steps[active + 1].title}</>}</span>
            <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" d="M7.300 15.700a1 1 0 0 1 0-1.400L11.600 10 7.300 5.700a1 1 0 0 1 1.400-1.400l5 5a1 1 0 0 1 0 1.400l-5 5a1 1 0 0 1-1.400 0Z" clipRule="evenodd" /></svg>
          </button>
        </div>
      </div>
    </section>
  );
}
