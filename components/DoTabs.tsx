"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { OPEN_SCHEDULES_EVENT } from "@/components/goalEvents";

export type DoTab = { id: string; label: string; /** A shorter name for phones. */ short?: string; icon: string; content: ReactNode };

const STORE_KEY = "mate-e:do-tab";

/**
 * The Do page's layout: the assistant in a panel beside the work (above it on phones), and the
 * rest in a few tabs so only one area shows at a time. Every tab stays mounted, so each card keeps
 * loading and listening for changes as before. A link to a section in another tab (such as
 * #follow-ups-heading, also from other pages) opens that tab first and then scrolls to it.
 */
export default function DoTabs({ tabs, aside }: { tabs: DoTab[]; aside: ReactNode }) {
  const [active, setActive] = useState(tabs[0]?.id ?? "");
  const root = useRef<HTMLDivElement>(null);

  /** Opens the tab holding the element with this id, then scrolls to it. False when there is no such element. */
  const reveal = useCallback((id: string, block: ScrollLogicalPosition = "start") => {
    const target = id ? document.getElementById(id) : null;
    if (!target || !root.current?.contains(target)) return false;
    const panel = target.closest<HTMLElement>("[data-do-panel]");
    if (panel?.dataset.doPanel) setActive(panel.dataset.doPanel);
    // Wait for the tab to show before scrolling.
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => target.scrollIntoView({ behavior: "smooth", block })));
    return true;
  }, []);

  useEffect(() => {
    const fromHash = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      return id ? reveal(id) : false;
    };
    // A section link from another page: the section may still be loading, so look again a few times.
    let tries = 0;
    let retry = 0;
    const id = decodeURIComponent(window.location.hash.slice(1));
    const lookAgain = () => {
      if (reveal(id) || ++tries >= 12) return;
      retry = window.setTimeout(lookAgain, 250);
    };
    if (id && !fromHash()) retry = window.setTimeout(lookAgain, 250);
    if (!id) {
      try {
        const saved = window.localStorage.getItem(STORE_KEY);
        if (saved && tabs.some((tab) => tab.id === saved)) setActive(saved);
      } catch {
        // Storage can be blocked; the first tab is fine.
      }
    }
    // Same-page links to a section ("Open inbox", "Draft it in Follow-ups") open its tab.
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href*='#']");
      if (!link || link.target === "_blank") return;
      const url = new URL(link.href, window.location.href);
      if (url.pathname !== window.location.pathname || !url.hash) return;
      if (reveal(decodeURIComponent(url.hash.slice(1)))) event.preventDefault();
    };
    const onSchedules = () => reveal("schedules-heading", "center");
    document.addEventListener("click", onClick);
    window.addEventListener("hashchange", fromHash);
    window.addEventListener(OPEN_SCHEDULES_EVENT, onSchedules);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener("hashchange", fromHash);
      window.removeEventListener(OPEN_SCHEDULES_EVENT, onSchedules);
      window.clearTimeout(retry);
    };
  }, [reveal, tabs]);

  function choose(id: string) {
    setActive(id);
    try {
      window.localStorage.setItem(STORE_KEY, id);
    } catch {
      // Not remembered; nothing else changes.
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === active);
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const next = step ? tabs[(index + step + tabs.length) % tabs.length] : event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[tabs.length - 1] : null;
    if (!next) return;
    event.preventDefault();
    choose(next.id);
    document.getElementById(`do-tab-${next.id}`)?.focus();
  }

  return (
    <div ref={root} className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)]">
      <aside aria-label="Assistant" className="lg:sticky lg:top-4 lg:order-2">{aside}</aside>

      <div className="min-w-0 lg:order-1">
        <div
          role="tablist"
          aria-label="Do"
          onKeyDown={onKeyDown}
          className="ai-quiet flex border-b border-slate-200 sm:gap-1"
        >
          {tabs.map((tab) => {
            const on = tab.id === active;
            return (
              <button
                key={tab.id}
                id={`do-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls={`do-panel-${tab.id}`}
                tabIndex={on ? 0 : -1}
                onClick={() => choose(tab.id)}
                className={`-mb-px flex min-w-0 flex-1 flex-col items-center gap-1 whitespace-nowrap border-b-2 px-1 py-2 text-xs font-medium transition-colors sm:flex-none sm:flex-row sm:gap-2 sm:px-3 sm:py-2.5 sm:text-sm ${on ? "border-teal-700 text-slate-950" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"}`}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 ${on ? "text-teal-700" : ""}`}><path d={tab.icon} /></svg>
                <span className="sm:hidden">{tab.short ?? tab.label}</span>
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {tabs.map((tab) => (
          <div
            key={tab.id}
            id={`do-panel-${tab.id}`}
            role="tabpanel"
            aria-labelledby={`do-tab-${tab.id}`}
            data-do-panel={tab.id}
            hidden={tab.id !== active}
            className="mt-5 flex flex-col gap-5"
          >
            {tab.content}
          </div>
        ))}
      </div>
    </div>
  );
}
