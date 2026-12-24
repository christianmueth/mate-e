"use client";

import { useState } from "react";
import { toast } from "sonner";
import { browserTimeZone } from "@/components/BriefingCard";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import { INBOX_CHANGED_EVENT } from "@/components/InboxCard";

export type AwayItem = {
  id: string;
  state: "done" | "ready" | "working" | "check";
  title: string;
  detail: string | null;
  goalTitle: string | null;
  at: string;
  link: { href: string; label: string } | null;
  stepId: string | null;
  canUndo: boolean;
  byYou: boolean;
  isNew: boolean;
};

export type AwayView = { items: AwayItem[]; newCount: number; seenAt: string | null; paused: boolean };

const ICON: Record<AwayItem["state"], { mark: string; className: string; label: string }> = {
  done: { mark: "✓", className: "bg-emerald-100 text-emerald-700", label: "Done" },
  ready: { mark: "✎", className: "bg-teal-100 text-teal-800", label: "Ready for you" },
  working: { mark: "", className: "bg-cyan-50", label: "Working on it" },
  check: { mark: "◷", className: "bg-slate-100 text-slate-600", label: "Check" },
};

function ago(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

const keyOf = (item: AwayItem) => `${item.id}|${item.state}`;

function Row({ item, busy, undo, hide }: { item: AwayItem; busy: string | null; undo: (item: AwayItem) => void; hide: (item: AwayItem) => void }) {
  const icon = ICON[item.state];
  return (
    <li className="flex items-start gap-3 py-2.5">
      <span aria-label={icon.label} className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${icon.className}`}>
        {item.state === "working" ? <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-teal-500" /> : <span aria-hidden="true">{icon.mark}</span>}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-slate-900">
          {item.title}
          {item.isNew ? <span className="ml-1.5 rounded-full bg-teal-700 px-1.5 py-px align-middle text-[10px] font-semibold text-white">New</span> : null}
        </p>
        {item.detail ? <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-600">{item.detail}</p> : null}
        <p className="mt-0.5 text-[11px] text-slate-500">
          {[item.state === "working" ? "In progress" : item.byYou ? "You approved it" : null, item.goalTitle && !item.title.includes(item.goalTitle) ? item.goalTitle : null, ago(item.at)].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-3 pt-0.5">
        {item.link ? (
          <a href={item.link.href} className="whitespace-nowrap text-xs font-medium text-teal-800 hover:underline">{item.link.label}</a>
        ) : null}
        {item.canUndo && item.stepId ? (
          <button type="button" disabled={busy !== null} onClick={() => undo(item)} className="whitespace-nowrap text-xs font-medium text-slate-600 hover:text-teal-800 hover:underline disabled:opacity-60">
            {busy === item.id ? "Undoing…" : "Undo"}
          </button>
        ) : null}
        <button type="button" onClick={() => hide(item)} aria-label={`Dismiss: ${item.title}`} title="Dismiss" className="-mr-1 flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
        </button>
      </div>
    </li>
  );
}

/**
 * "While you were away", a tab of the Autopilot card: what Autopilot did on its own in the last
 * week, what it wrote for the user (waiting in the inbox), what it is still writing, and its checks.
 * New since the last look first.
 */
export default function AwayPanel({ view, onChanged }: { view: AwayView | null; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  // Dismissed here, so they go at once while the change saves.
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const [clearedAt, setClearedAt] = useState<string | null>(null);

  async function save(body: Record<string, string>) {
    try {
      const response = await fetch("/api/autopilot/away", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error();
    } catch {
      toast.error("Couldn't save that. Try again.");
      setGone(new Set());
      setClearedAt(null);
    } finally {
      onChanged();
    }
  }

  function hide(item: AwayItem) {
    setGone((current) => new Set(current).add(keyOf(item)));
    void save({ op: "hide", key: keyOf(item) });
  }

  function clearAll() {
    setClearedAt(new Date().toISOString());
    void save({ op: "clear" });
  }

  async function undo(item: AwayItem) {
    setBusy(item.id);
    try {
      const response = await fetch(`/api/autopilot/steps/${item.stepId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "undo", tz: browserTimeZone() }) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "That didn't work.");
      toast.success(data.message || "Undone.");
      window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      window.dispatchEvent(new Event(INBOX_CHANGED_EVENT));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That didn't work.");
    } finally {
      setBusy(null);
      onChanged();
    }
  }

  const items = (view?.items ?? []).filter((item) => !gone.has(keyOf(item)) && (!clearedAt || item.at > clearedAt));
  const fresh = items.filter((item) => item.isNew);
  const earlier = items.filter((item) => !item.isNew);
  const shownEarlier = all ? earlier : earlier.slice(0, fresh.length ? 3 : 6);

  return (
    <div className="rounded-2xl border border-emerald-100 bg-white/90 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-slate-600">
          {!view
            ? "Loading what Autopilot did…"
            : fresh.length
              ? `Autopilot did ${fresh.length} thing${fresh.length === 1 ? "" : "s"} since you last looked.`
              : items.length
                ? "Nothing new since you last looked. Here's the last week."
                : view.items.length || clearedAt || gone.size
                  ? "All cleared. New things Autopilot does show up here."
                  : "Autopilot hasn't done anything in the last week yet."}
        </p>
        {items.length ? (
          <button type="button" onClick={clearAll} className="shrink-0 whitespace-nowrap rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-50">Clear all</button>
        ) : null}
      </div>
      {view?.paused ? (
        <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">Autopilot is paused, so it isn&rsquo;t starting anything on its own. Turn it back on in Settings.</p>
      ) : null}

      {fresh.length ? (
        <div className="mt-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-teal-800">New</h3>
          <ul className="divide-y divide-slate-100">
            {fresh.map((item) => <Row key={item.id} item={item} busy={busy} undo={(entry) => void undo(entry)} hide={hide} />)}
          </ul>
        </div>
      ) : null}

      {shownEarlier.length ? (
        <div className="mt-3">
          {fresh.length ? <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Earlier this week</h3> : null}
          <ul className="divide-y divide-slate-100">
            {shownEarlier.map((item) => <Row key={item.id} item={item} busy={busy} undo={(entry) => void undo(entry)} hide={hide} />)}
          </ul>
          {earlier.length > shownEarlier.length || all ? (
            <button type="button" onClick={() => setAll((value) => !value)} className="mt-1 text-xs font-medium text-teal-800 hover:underline">
              {all ? "Show less" : `Show all ${earlier.length}`}
            </button>
          ) : null}
        </div>
      ) : null}

      {view && !view.items.length && !clearedAt && !gone.size ? (
        <p className="mt-3 text-xs leading-5 text-slate-500">
          When it moves a session, sends a follow-up, writes a reply or builds a document for a goal, it shows up here, with an Undo where it changed something.
        </p>
      ) : null}
    </div>
  );
}
