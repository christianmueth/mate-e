"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AwayPanel, { SHOW_AWAY_EVENT, type AwayView } from "@/components/AwayPanel";
import { SCHEDULES_CHANGED_EVENT } from "@/components/BriefingCard";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import { INBOX_CHANGED_EVENT } from "@/components/InboxCard";
import ProjectMemoryCard from "@/components/ProjectMemoryCard";
import ScheduledInstructionsCard from "@/components/ScheduledInstructionsCard";

type Tab = "scheduled" | "away";

/**
 * The dropdown at the bottom of the Do page: project memory, and one space shared by Scheduled and
 * "While you were away" (what Autopilot did), with a switch between them. The summary says how
 * many things Autopilot did since the user last looked.
 */
export default function MemoryAndSchedules() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("scheduled");
  const [away, setAway] = useState<AwayView | null>(null);
  const [seen, setSeen] = useState(false);
  const picked = useRef(false);
  const root = useRef<HTMLDetailsElement>(null);

  const load = useCallback(async () => {
    const data = (await fetch("/api/autopilot/away", { cache: "no-store" }).then((response) => response.json()).catch(() => null)) as ({ ok?: boolean } & AwayView) | null;
    if (!data?.ok) return;
    setAway(data);
    // New activity: open on it, unless the user already chose a side.
    if (!picked.current && data.newCount) setTab("away");
  }, []);

  useEffect(() => {
    void load();
    const events = [TASKS_CHANGED_EVENT, INBOX_CHANGED_EVENT, SCHEDULES_CHANGED_EVENT];
    for (const name of events) window.addEventListener(name, load);
    const show = () => {
      picked.current = true;
      setOpen(true);
      setTab("away");
      window.setTimeout(() => root.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    };
    window.addEventListener(SHOW_AWAY_EVENT, show);
    return () => {
      for (const name of events) window.removeEventListener(name, load);
      window.removeEventListener(SHOW_AWAY_EVENT, show);
    };
  }, [load]);

  // Once the user has looked, the activity so far is no longer new (it stays marked until the next visit).
  useEffect(() => {
    if (!open || tab !== "away" || !away?.newCount || seen) return;
    setSeen(true);
    void fetch("/api/autopilot/away", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "seen" }) }).catch(() => undefined);
  }, [open, tab, away, seen]);

  const newCount = seen ? 0 : away?.newCount ?? 0;
  const choose = (next: Tab) => {
    picked.current = true;
    setTab(next);
  };

  return (
    <details ref={root} open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="group scroll-mt-6">
      <summary className="ai-card flex w-fit cursor-pointer list-none items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-600 shadow-sm hover:text-teal-900 [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90">›</span>
        Memory, schedules and Autopilot
        {newCount ? (
          <span className="rounded-full bg-teal-700 px-2 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-white">{newCount} new while you were away</span>
        ) : null}
      </summary>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <ProjectMemoryCard />
        <div className="flex min-w-0 flex-col gap-3">
          <div role="tablist" aria-label="Show" className="flex w-fit rounded-full border border-slate-200 bg-white p-0.5 text-xs shadow-sm">
            {([
              { value: "scheduled", text: "Scheduled" },
              { value: "away", text: "While you were away" },
            ] as const).map((option) => (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={tab === option.value}
                onClick={() => choose(option.value)}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 font-medium transition-colors ${tab === option.value ? "bg-gradient-to-r from-teal-900 to-teal-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}
              >
                {option.text}
                {option.value === "away" && newCount ? (
                  <span className={`rounded-full px-1.5 text-[10px] font-semibold ${tab === "away" ? "bg-white/25 text-white" : "bg-teal-700 text-white"}`}>{newCount}</span>
                ) : null}
              </button>
            ))}
          </div>
          <div role="tabpanel">
            {tab === "scheduled" ? <ScheduledInstructionsCard /> : <AwayPanel view={away} onChanged={() => void load()} />}
          </div>
        </div>
      </div>
    </details>
  );
}
