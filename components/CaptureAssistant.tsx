"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { LogoMark } from "@/components/AnimatedLogo";
import type { CaptureSummary } from "@/lib/captures";
import { HTML_MARKER, htmlBody } from "@/lib/captureContent";
import { sanitizeCaptureHtml } from "@/lib/sanitizeHtml";
import { CAPTURE_KINDS, type CaptureKind } from "@/components/CaptureLibrary";
import SlideView from "@/components/SlideView";
import { deckStyle, parsePresentation } from "@/lib/presentationContent";

/**
 * Edit-with-Mate-E panel on the capture page. The person picks which capture to edit
 * (the open one by default), describes a change, previews Mate-E's revision, then
 * applies or discards it. Applied edits can be undone.
 */

type Saved = { title: string; notes: string; slug?: string };
type Proposal = { captureId: string; title: string; notes: string; summary: string };
export type CapturePreview = { title: string; notes: string; summary: string; apply: () => void; discard: () => void; applying: boolean };
type Entry =
  | { id: string; kind: "user"; text: string }
  | { id: string; kind: "reply"; text: string }
  | { id: string; kind: "proposal"; proposal: Proposal; status: "pending" | "applied" | "discarded" | "undone"; previous?: Saved };

const QUICK_EDITS: Record<CaptureKind, string[]> = {
  briefing: [
  "Tighten it up",
  "Fix grammar and clarity",
  "Add a short summary at the top",
  "Turn it into bullet points",
  "Suggest a better title",
  ],
  presentation: [
    "Make it shorter",
    "Tighten the bullets",
    "Add an agenda slide",
    "Write fuller speaker notes",
    "Give it a stronger opening",
    "Restyle it to fit the topic",
  ],
};

let entryCounter = 0;
const nextId = () => `e${++entryCounter}`;

export default function CaptureAssistant({
  kind = "briefing",
  currentId,
  currentTitle,
  busy,
  onApplied,
  onPreview,
}: {
  kind?: CaptureKind;
  /** The capture open on the page, if it is saved. */
  currentId?: string;
  currentTitle?: string;
  /** True while the open capture is being edited by hand. */
  busy?: boolean;
  /** Called after an edit is saved (or undone) so the page can show the new text. */
  onApplied: (captureId: string, saved: Saved) => void;
  /** A pending edit to the open capture, shown full size on the page. */
  onPreview?: (preview: CapturePreview | null) => void;
}) {
  const names = CAPTURE_KINDS[kind];
  const [captures, setCaptures] = useState<CaptureSummary[]>([]);
  const [targetId, setTargetId] = useState(currentId ?? "");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const threadRef = useRef<HTMLDivElement>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  useEffect(() => {
    fetch(names.api, { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { ok?: boolean; captures?: CaptureSummary[] }) => setCaptures(data?.ok ? data.captures ?? [] : []))
      .catch(() => setCaptures([]));
  }, [names]);

  // Follow the page when another capture is opened.
  useEffect(() => {
    if (currentId) setTargetId(currentId);
  }, [currentId]);

  // A new target starts a new conversation.
  useEffect(() => setEntries([]), [targetId]);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" });
  }, [entries]);

  const options = (() => {
    const list = captures.map((capture) => ({ id: capture.id, title: capture.title }));
    if (currentId && !list.some((item) => item.id === currentId)) list.unshift({ id: currentId, title: currentTitle || `Untitled ${names.one}` });
    return list;
  })();
  const currentOption = options.find((item) => item.id === currentId) ?? null;
  const otherOptions = options.filter((item) => item.id !== currentId);
  const targetTitle = options.find((item) => item.id === targetId)?.title || "";
  const isCurrent = Boolean(targetId && targetId === currentId);
  const blocked = isCurrent && busy;

  async function send(text: string) {
    const instruction = text.trim();
    if (!instruction || !targetId || sending || blocked) return;
    const history = entries.map((entry): { role: "user" | "assistant"; content: string } =>
      entry.kind === "user" ? { role: "user", content: entry.text }
        : { role: "assistant", content: entry.kind === "reply" ? entry.text : entry.proposal.summary },
    );
    setEntries((current) => [...current, { id: nextId(), kind: "user", text: instruction }]);
    setDraft("");
    setSending(true);
    try {
      const response = await fetch(`${names.api}/${encodeURIComponent(targetId)}/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction, history }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; changed?: boolean; title?: string; notes?: string; summary?: string; reply?: string; error?: string }
        | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Mate-E couldn't edit this right now.");
      if (data.changed && data.notes && data.title) {
        const proposal = { captureId: targetId, title: data.title, notes: data.notes, summary: data.summary || "Here's the revised version." };
        // An open proposal is replaced by the newer one.
        setEntries((current) => [
          ...current.map((entry) => (entry.kind === "proposal" && entry.status === "pending" ? { ...entry, status: "discarded" as const } : entry)),
          { id: nextId(), kind: "proposal", proposal, status: "pending" },
        ]);
      } else {
        setEntries((current) => [...current, { id: nextId(), kind: "reply", text: data.reply || "Nothing to change." }]);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Mate-E couldn't edit this right now.";
      setEntries((current) => [...current, { id: nextId(), kind: "reply", text: message }]);
    } finally {
      setSending(false);
    }
  }

  async function patch(captureId: string, saved: Saved) {
    const response = await fetch(`${names.api}/${encodeURIComponent(captureId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: saved.title, notes: saved.notes }),
    });
    const data = (await response.json().catch(() => null)) as { ok?: boolean; title?: string; notes?: string; slug?: string; error?: string } | null;
    if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't save that change.");
    return { title: data.title ?? saved.title, notes: data.notes ?? saved.notes, slug: data.slug };
  }

  async function apply(entryId: string) {
    const entry = entriesRef.current.find((item) => item.id === entryId);
    if (!entry || entry.kind !== "proposal" || entry.status !== "pending" || applyingId) return;
    const { proposal } = entry;
    if (proposal.captureId === currentId && busy) {
      toast.error("Finish or cancel your own edits first.");
      return;
    }
    setApplyingId(entryId);
    try {
      // Keep the version being replaced, so the edit can be undone.
      const previous = await readCapture(names.api, proposal.captureId);
      const saved = await patch(proposal.captureId, { title: proposal.title, notes: kind === "presentation" ? proposal.notes : `${HTML_MARKER}${sanitizeCaptureHtml(htmlBody(proposal.notes))}` });
      setEntries((current) => current.map((item) => (item.id === entryId ? { ...item, status: "applied" as const, previous: previous ?? undefined } : item)));
      setCaptures((current) => current.map((capture) => (capture.id === proposal.captureId ? { ...capture, title: saved.title } : capture)));
      onApplied(proposal.captureId, saved);
      toast.success(proposal.captureId === currentId ? "Change applied." : `Change applied to "${saved.title}".`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save that change.");
    } finally {
      setApplyingId(null);
    }
  }

  async function undo(entryId: string) {
    const entry = entriesRef.current.find((item) => item.id === entryId);
    if (!entry || entry.kind !== "proposal" || entry.status !== "applied" || !entry.previous || applyingId) return;
    setApplyingId(entryId);
    try {
      const saved = await patch(entry.proposal.captureId, entry.previous);
      setEntries((current) => current.map((item) => (item.id === entryId ? { ...item, status: "undone" as const } : item)));
      setCaptures((current) => current.map((capture) => (capture.id === entry.proposal.captureId ? { ...capture, title: saved.title } : capture)));
      onApplied(entry.proposal.captureId, saved);
      toast.success("Change undone.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't undo that change.");
    } finally {
      setApplyingId(null);
    }
  }

  // Hand the open capture's pending edit to the page, which has room to show it.
  const pending = entries.find(
    (entry): entry is Extract<Entry, { kind: "proposal" }> => entry.kind === "proposal" && entry.status === "pending" && entry.proposal.captureId === currentId,
  );
  const pendingApplying = Boolean(pending && applyingId === pending.id);
  useEffect(() => {
    if (!onPreview) return;
    onPreview(
      pending
        ? { ...pending.proposal, applying: pendingApplying, apply: () => void apply(pending.id), discard: () => discard(pending.id) }
        : null,
    );
    // apply/discard read the latest entries through entriesRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, pendingApplying, onPreview]);
  useEffect(() => () => onPreview?.(null), [onPreview]);

  function discard(entryId: string) {
    setEntries((current) => current.map((item) => (item.id === entryId && item.kind === "proposal" ? { ...item, status: "discarded" as const } : item)));
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <LogoMark busy={sending} />
          <h2 className="text-sm font-semibold text-slate-950">Edit with Mate-E</h2>
        </div>
        {entries.length ? (
          <button type="button" onClick={() => setEntries([])} className="text-xs text-slate-500 hover:text-slate-900">
            Clear
          </button>
        ) : null}
      </div>

      <label className="mt-3 block text-xs font-medium text-slate-600" htmlFor="capture-assistant-target">
        {kind === "presentation" ? "Presentation" : "Capture briefing"} to edit
      </label>
      <select
        id="capture-assistant-target"
        value={targetId}
        onChange={(event) => setTargetId(event.target.value)}
        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
      >
        {!targetId ? <option value="">Choose a {names.one}…</option> : null}
        {currentOption ? (
          <optgroup label="Open now">
            <option value={currentOption.id}>{currentOption.title}</option>
          </optgroup>
        ) : null}
        {otherOptions.length ? (
          <optgroup label={currentOption ? `Other ${names.many}` : names.heading}>
            {otherOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </optgroup>
        ) : null}
      </select>
      {targetId && !isCurrent ? (
        <p className="mt-1 text-xs text-slate-500">
          Editing a different {names.one} ·{" "}
          <Link href={names.href(targetId)} className="font-medium text-slate-700 underline underline-offset-2 hover:text-slate-950">
            Open it
          </Link>
        </p>
      ) : null}

      <div ref={threadRef} className="mt-3 min-h-[6rem] flex-1 space-y-3 overflow-y-auto pr-1">
        {!entries.length ? (
          <div className="space-y-2">
            <p className="text-xs text-slate-500">
              Describe a change, or pick one. You&apos;ll see the result before anything is saved.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_EDITS[kind].map((label) => (
                <button
                  key={label}
                  type="button"
                  disabled={!targetId || sending || blocked}
                  onClick={() => void send(label)}
                  className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:border-slate-300 hover:bg-white disabled:opacity-50"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {entries.map((entry) =>
          entry.kind === "user" ? (
            <div key={entry.id} className="ml-6 rounded-2xl rounded-br-md bg-slate-950 px-3 py-2 text-sm text-white">
              {entry.text}
            </div>
          ) : entry.kind === "reply" ? (
            <div key={entry.id} className="mr-6 rounded-2xl rounded-bl-md bg-slate-100 px-3 py-2 text-sm text-slate-800">
              {entry.text}
            </div>
          ) : (
            <ProposalCard
              key={entry.id}
              kind={kind}
              entry={entry}
              previewOnPage={Boolean(onPreview) && entry.proposal.captureId === currentId}
              applying={applyingId === entry.id}
              onApply={() => void apply(entry.id)}
              onDiscard={() => discard(entry.id)}
              onUndo={() => void undo(entry.id)}
            />
          ),
        )}
        {sending ? <div role="status" className="mr-6 flex items-center gap-2.5 rounded-2xl rounded-bl-md bg-slate-100 px-3 py-2 text-sm"><span aria-hidden="true" className="ai-dots shrink-0"><i /><i /><i /></span><span className="ai-shimmer min-w-0">Editing “{targetTitle}”…</span></div> : null}
      </div>

      <form
        className="mt-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
        }}
      >
        <div className={`ai-composer ${sending ? "ai-composer-busy" : ""}`}>
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send(draft);
              }
            }}
            rows={2}
            maxLength={2000}
            disabled={!targetId || blocked}
            placeholder={blocked ? "Save or cancel your edits to use Mate-E" : targetId ? kind === "presentation" ? "e.g. Add a slide on pricing" : "e.g. Make the intro shorter" : "Choose a capture first"}
            aria-label="What should Mate-E change?"
            className="block w-full resize-none rounded-[0.9rem] bg-white px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 disabled:bg-slate-50"
          />
        </div>
        <button
          type="submit"
          disabled={!draft.trim() || !targetId || sending || blocked}
          className="mt-2 w-full rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600"
        >
          {sending ? "Working…" : "Suggest edit"}
        </button>
      </form>
    </div>
  );
}

async function readCapture(api: string, id: string): Promise<Saved | null> {
  const response = await fetch(`${api}/${encodeURIComponent(id)}`, { cache: "no-store" }).catch(() => null);
  if (!response?.ok) return null;
  const data = (await response.json().catch(() => null)) as { ok?: boolean; title?: string; notes?: string } | null;
  return data?.ok && typeof data.title === "string" && typeof data.notes === "string" ? { title: data.title, notes: data.notes } : null;
}

function ProposalCard({
  kind,
  entry,
  previewOnPage,
  applying,
  onApply,
  onDiscard,
  onUndo,
}: {
  kind: CaptureKind;
  entry: Extract<Entry, { kind: "proposal" }>;
  previewOnPage: boolean;
  applying: boolean;
  onApply: () => void;
  onDiscard: () => void;
  onUndo: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const { proposal, status } = entry;
  const slides = kind === "presentation" && status === "pending" && !previewOnPage ? parsePresentation(proposal.notes) : null;
  const muted = status === "discarded" || status === "undone";

  return (
    <div className={muted ? "rounded-2xl border border-slate-200 bg-white p-3 opacity-60" : "rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3"}>
      <p className="text-sm text-slate-800">{proposal.summary}</p>
      {status === "pending" && previewOnPage ? (
        <p className="mt-1 text-xs text-emerald-800">The suggested version is shown on the page.</p>
      ) : status === "pending" ? (
        <details className="mt-2 rounded-xl border border-slate-200 bg-white" open>
          <summary className="cursor-pointer px-3 py-1.5 text-xs font-medium text-slate-600">Preview</summary>
          <div className="max-h-56 overflow-y-auto border-t border-slate-100 px-3 py-2">
            <p className="text-sm font-semibold text-slate-950">{proposal.title}</p>
            {kind === "presentation" ? (
              <div className="mt-2 grid gap-2">
                {slides?.slides.map((slide, index) => <div key={index} className="overflow-hidden rounded-lg border border-slate-200"><SlideView slide={slide} theme={deckStyle(slides)} index={index} /></div>)}
              </div>
            ) : (
              <div
                className="capture-doc mt-1 text-[13px] leading-6 text-slate-800"
                dangerouslySetInnerHTML={{ __html: mounted ? sanitizeCaptureHtml(htmlBody(proposal.notes)) : "" }}
              />
            )}
          </div>
        </details>
      ) : null}
      <div className="mt-2 flex items-center gap-2">
        {status === "pending" ? (
          <>
            <button type="button" onClick={onApply} disabled={applying} className="rounded-full bg-slate-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60">
              {applying ? "Applying…" : "Apply"}
            </button>
            <button type="button" onClick={onDiscard} disabled={applying} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
              Discard
            </button>
          </>
        ) : status === "applied" ? (
          <>
            <span className="text-xs font-medium text-emerald-700">Applied</span>
            {entry.previous ? (
              <button type="button" onClick={onUndo} disabled={applying} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                {applying ? "Undoing…" : "Undo"}
              </button>
            ) : null}
          </>
        ) : (
          <span className="text-xs text-slate-500">{status === "undone" ? "Undone" : "Discarded"}</span>
        )}
      </div>
    </div>
  );
}
