"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The free task list generator behind a dropdown button, under the hero's buttons. A native
 * <details>, so it works without JavaScript and its contents stay in the page for search engines.
 * A link to #free-task-list-generator opens it.
 */
export default function GeneratorDropdown({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (window.location.hash === "#free-task-list-generator" && ref.current) ref.current.open = true;
  }, []);
  return (
    <details ref={ref} id="free-task-list-generator" className="group w-full max-w-2xl scroll-mt-24">
      <summary className="mx-auto flex w-fit cursor-pointer list-none items-center gap-2 rounded-full border border-teal-200 bg-white px-5 py-2.5 text-teal-900 shadow-sm transition hover:border-teal-300 hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 [&::-webkit-details-marker]:hidden">
        <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4 text-teal-600" fill="currentColor"><path d="M10 1.500c.4 3.700 1.300 5.200 5 6-3.700.8-4.600 2.300-5 6-.4-3.700-1.300-5.200-5-6 3.700-.8 4.600-2.300 5-6Zm5.500 10c.2 1.700.6 2.400 2.300 2.700-1.700.3-2.100 1-2.300 2.700-.2-1.700-.6-2.400-2.300-2.700 1.700-.3 2.100-1 2.300-2.700Z" /></svg>
        <h2 className="text-sm font-semibold">Free AI Task List Generator</h2>
        <span className="hidden text-xs text-slate-500 sm:inline">No signup</span>
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-teal-600 transition-transform group-open:rotate-180 motion-reduce:transition-none">
          <path d="m5 7.500 5 5 5-5" />
        </svg>
      </summary>
      <div className="pop-open mt-4 rounded-[1.75rem] border border-teal-100 bg-white p-4 shadow-sm sm:p-6">
        <p className="mb-4 text-balance text-center text-sm leading-6 text-slate-600">A free AI action plan generator: type a goal and get an ordered task list to work through.</p>
        {children}
      </div>
    </details>
  );
}
