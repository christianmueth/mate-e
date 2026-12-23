"use client";

import { useEffect, useRef, useState } from "react";
import ProjectMemoryCard from "@/components/ProjectMemoryCard";
import ScheduledInstructionsCard from "@/components/ScheduledInstructionsCard";
import { OPEN_SCHEDULES_EVENT } from "@/components/goalEvents";

/** The dropdown at the bottom of the Do page: what Mate-E remembers, and what it does on a schedule. */
export default function MemoryAndSchedules() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const show = () => {
      setOpen(true);
      window.setTimeout(() => (document.getElementById("schedules-heading") ?? root.current)?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
    };
    window.addEventListener(OPEN_SCHEDULES_EVENT, show);
    return () => window.removeEventListener(OPEN_SCHEDULES_EVENT, show);
  }, []);

  return (
    <details ref={root} open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="group">
      <summary className="ai-card w-fit cursor-pointer list-none rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-600 shadow-sm hover:text-teal-900 [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="mr-1.5 inline-block transition-transform group-open:rotate-90">›</span>
        Memory and schedules
      </summary>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <ProjectMemoryCard />
        <ScheduledInstructionsCard />
      </div>
    </details>
  );
}
