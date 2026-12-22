"use client";

import { useEffect, useId, useState, type ReactNode } from "react";

/**
 * A section with a heading and an on/off switch that shows or hides what is inside.
 * The contents stay in the page while hidden, so they are still there for search engines.
 */
export default function ToggleSection({ id, title, hint, children, defaultOn = false }: { id: string; title: string; hint: string; children: ReactNode; defaultOn?: boolean }) {
  const [on, setOn] = useState(defaultOn);
  const panelId = useId();
  // A link straight to the section (#id) opens it.
  useEffect(() => {
    if (window.location.hash === `#${id}`) setOn(true);
  }, [id]);
  return (
    <section aria-labelledby={id} className="ai-card mx-auto w-full max-w-3xl rounded-[2rem] border border-teal-100 bg-white px-5 py-4 shadow-sm sm:px-7">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 text-left">
          <h2 id={id} className="scroll-mt-24 text-lg font-semibold tracking-tight text-teal-950 sm:text-xl">{title}</h2>
          <p className="text-sm text-slate-600">{hint}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-controls={panelId}
          aria-label={`Show the ${title}`}
          onClick={() => setOn((value) => !value)}
          className={`relative h-8 w-14 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 motion-reduce:transition-none ${on ? "bg-teal-600" : "bg-slate-300"}`}
        >
          <span className={`absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${on ? "translate-x-6" : ""}`} />
        </button>
      </div>
      <div id={panelId} hidden={!on} className="mt-5 text-center">
        {children}
      </div>
    </section>
  );
}
