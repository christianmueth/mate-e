"use client";

import { useState } from "react";
import CaptureLibrary, { type CaptureKind } from "@/components/CaptureLibrary";
import CreateForm from "@/components/CreateForm";

const TABS: Array<{ id: CaptureKind; label: string; hint: string }> = [
  { id: "briefing", label: "Capture briefings", hint: "Notes and files into a written summary" },
  { id: "presentation", label: "Capture presentations", hint: "Notes and files into PowerPoint slides" },
];

/**
 * The top of the Capture tab: make a briefing or a presentation from the same box, with the
 * saved ones of that kind beside it. One form for both, so what was typed stays on a switch.
 */
export default function CaptureStudio({ initialKind, projectName }: { initialKind: CaptureKind; projectName: string }) {
  const [kind, setKind] = useState(initialKind);
  const [busy, setBusy] = useState(false);

  function choose(next: CaptureKind) {
    setKind(next);
    // So a reload or the back button returns to the same choice.
    const url = new URL(window.location.href);
    if (next === "presentation") url.searchParams.set("make", next);
    else url.searchParams.delete("make");
    window.history.replaceState(window.history.state, "", url);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="ai-card min-w-0 rounded-[1.5rem] border border-slate-200 bg-white p-5 shadow-sm md:p-6">
        <div role="tablist" aria-label="What to make" className="mb-5 grid gap-1.5 rounded-2xl bg-slate-100 p-1.5 sm:grid-cols-2">
          {TABS.map((tab) => {
            const active = kind === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`capture-tab-${tab.id}`}
                aria-selected={active}
                aria-controls="capture-make-panel"
                disabled={busy && !active}
                onClick={() => choose(tab.id)}
                className={`rounded-xl px-4 py-2.5 text-left transition disabled:opacity-50 ${active ? "bg-white shadow-sm ring-1 ring-teal-200" : "hover:bg-white/60"}`}
              >
                <span className={`block text-sm font-semibold ${active ? "text-teal-900" : "text-slate-700"}`}>{tab.label}</span>
                <span className="block text-xs text-slate-500">{tab.hint}</span>
              </button>
            );
          })}
        </div>
        <div role="tabpanel" id="capture-make-panel" aria-labelledby={`capture-tab-${kind}`}>
          <CreateForm defaultGenerationMode="notes" lockedGenerationMode="notes" currentProjectName={projectName} output={kind} onBusyChange={setBusy} />
        </div>
      </section>
      <aside className="ai-card min-w-0 rounded-[1.5rem] border border-slate-200 bg-white p-5 shadow-sm">
        <CaptureLibrary key={kind} kind={kind} />
      </aside>
    </div>
  );
}
