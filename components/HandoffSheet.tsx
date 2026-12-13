"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Handoff, HandoffType } from "@/lib/handoff";

/**
 * Preview between the Do conversation and another tab. Mate-E drafts a structured summary
 * of the conversation; the user checks the project, title, summary and items, then opens
 * it in Plan (the plan builder starts from it) or Capture (it is saved as a briefing).
 * Nothing switches tabs until the user confirms.
 */

const STORAGE_PREFIX = "mate-e:handoff:";

export function readHandoffDraft(id: string): Handoff | null {
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${id}`);
    return raw ? (JSON.parse(raw) as Handoff) : null;
  } catch {
    return null;
  }
}

export function clearHandoffDraft(id: string) {
  try {
    window.sessionStorage.removeItem(`${STORAGE_PREFIX}${id}`);
  } catch {
    // Private mode: nothing was stored.
  }
}

/** Same layout as the server's handoffToMarkdown, for the capture text. */
function toMarkdown(draft: Handoff) {
  const parts: string[] = [];
  if (draft.summary.trim()) parts.push(draft.summary.trim());
  if (draft.items.length) parts.push(`## Key points\n${draft.items.map((item) => `- ${item}`).join("\n")}`);
  if (draft.dates.length) parts.push(`## Dates\n${draft.dates.map((item) => `- ${item.date}: ${item.label}`).join("\n")}`);
  if (draft.openQuestions.length) parts.push(`## Open questions\n${draft.openQuestions.map((item) => `- ${item}`).join("\n")}`);
  return parts.join("\n\n");
}

const lines = (value: string) => value.split("\n").map((line) => line.replace(/^\s*[-*•]\s*/, "").trim()).filter(Boolean);

type ProjectOption = { id: string; title: string; active: boolean };

export default function HandoffSheet({ type, timeZone, onClose }: { type: HandoffType; timeZone: string; onClose: () => void }) {
  const [draft, setDraft] = useState<Handoff | null>(null);
  const [itemsText, setItemsText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [opening, setOpening] = useState(false);
  const label = type === "plan" ? "plan" : "capture";

  useEffect(() => {
    let cancelled = false;
    fetch("/api/assistant/handoff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, timeZone }),
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as { ok?: boolean; handoff?: Handoff; error?: string } | null;
        if (!response.ok || !data?.ok || !data.handoff) throw new Error(data?.error || "Couldn't draft that right now.");
        if (cancelled) return;
        setDraft(data.handoff);
        setItemsText(data.handoff.items.join("\n"));
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : "Couldn't draft that right now."));
    fetch("/api/projects", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { ok?: boolean; projects?: ProjectOption[] }) => !cancelled && data.ok && setProjects(data.projects ?? []))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [type, timeZone]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && !opening && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, opening]);

  async function open() {
    if (!draft || opening || !draft.title.trim()) return;
    const final: Handoff = { ...draft, title: draft.title.trim(), items: lines(itemsText) };
    setOpening(true);
    try {
      if (type === "plan") {
        const id = Date.now().toString(36);
        window.sessionStorage.setItem(`${STORAGE_PREFIX}${id}`, JSON.stringify(final));
        window.location.assign(`/app/workspace/operations?draft=${id}`);
        return;
      }
      const response = await fetch("/api/captures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: final.title, notes: toMarkdown(final), projectId: final.projectId, fromDo: true }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; id?: string; error?: string } | null;
      if (!response.ok || !data?.ok || !data.id) throw new Error(data?.error || "Couldn't save the capture.");
      window.location.assign(`/app/study-notes/view?deckId=${encodeURIComponent(data.id)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't open that.");
      setOpening(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30" role="dialog" aria-modal="true" aria-label={`Make a ${label} from this conversation`} onClick={() => !opening && onClose()}>
      <div className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">From this conversation</p>
            <h2 className="mt-1 text-lg font-semibold text-slate-950">{type === "plan" ? "Make a plan" : "Capture a briefing"}</h2>
          </div>
          <button type="button" onClick={onClose} disabled={opening} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 text-lg text-slate-700 hover:bg-slate-50">×</button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {error ? (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>
          ) : !draft ? (
            <div className="space-y-3" aria-live="polite">
              <p className="text-sm text-slate-600">Mate-E is reading the conversation and drafting your {label}…</p>
              {[0, 1, 2, 3].map((i) => <div key={i} className="h-10 animate-pulse rounded-xl bg-slate-100" />)}
            </div>
          ) : (
            <div className="grid gap-4">
              <label className="text-sm font-medium text-slate-800">
                Project
                <select
                  value={draft.projectId}
                  onChange={(event) => setDraft({ ...draft, projectId: event.target.value })}
                  className={inputClass}
                >
                  {projects.length ? null : <option value={draft.projectId}>Current project</option>}
                  {projects.map((project) => <option key={project.id} value={project.id}>{project.title}{project.active ? " (current)" : ""}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-800">
                Title
                <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} maxLength={160} className={inputClass} />
              </label>
              <label className="text-sm font-medium text-slate-800">
                {type === "plan" ? "Goal" : "Summary"}
                <textarea value={draft.summary} onChange={(event) => setDraft({ ...draft, summary: event.target.value })} className={`${inputClass} min-h-24`} />
              </label>
              <label className="text-sm font-medium text-slate-800">
                {type === "plan" ? "Steps discussed" : "Key points"} <span className="font-normal text-slate-500">(one per line)</span>
                <textarea value={itemsText} onChange={(event) => setItemsText(event.target.value)} className={`${inputClass} min-h-32`} />
              </label>
              {type === "plan" ? (
                <label className="text-sm font-medium text-slate-800">
                  Deadline <span className="font-normal text-slate-500">(optional)</span>
                  <input type="date" value={draft.deadline ?? ""} onChange={(event) => setDraft({ ...draft, deadline: event.target.value || null })} className={`${inputClass} w-auto`} />
                </label>
              ) : null}
              {draft.dates.length ? (
                <div className="text-sm">
                  <p className="font-medium text-slate-800">Dates mentioned</p>
                  <ul className="mt-1 space-y-1">
                    {draft.dates.map((item, index) => (
                      <li key={`${item.date}-${index}`} className="flex items-center justify-between gap-2 text-slate-700">
                        <span>{new Date(`${item.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · {item.label}</span>
                        <button type="button" onClick={() => setDraft({ ...draft, dates: draft.dates.filter((_, i) => i !== index) })} aria-label={`Remove ${item.label}`} className="rounded-full px-2 text-xs text-slate-400 hover:bg-rose-50 hover:text-rose-700">✕</button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {draft.openQuestions.length ? (
                <div className="text-sm">
                  <p className="font-medium text-slate-800">Still open</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-slate-700">
                    {draft.openQuestions.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-5 py-4">
          <button
            type="button"
            onClick={() => void open()}
            disabled={!draft || opening || !draft.title.trim()}
            className="rounded-full bg-slate-950 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600"
          >
            {opening ? "Opening…" : type === "plan" ? "Open in Plan" : "Save and open in Capture"}
          </button>
          <button type="button" onClick={onClose} disabled={opening} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50">Cancel</button>
          {type === "plan" && draft ? <p className="w-full text-xs text-slate-500">Mate-E builds the plan on the Plan tab. You review it there before anything is added.</p> : null}
        </div>
      </div>
    </div>
  );
}

const inputClass = "mt-1.5 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-slate-900";
