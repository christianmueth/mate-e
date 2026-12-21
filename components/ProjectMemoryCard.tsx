"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import Skeleton from "@/components/Skeleton";
import SectionIcon from "@/components/SectionIcon";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";

type MemoryKind = "decision" | "fact" | "preference" | "blocker";
type MemoryItem = { id: string; kind: MemoryKind; content: string; aboutUser: boolean; source: string; sourceUrl?: string | null; createdAt: string };
type ProjectInfo = { id: string; title: string; summary: string | null; summaryUpdatedAt: string | null };

const KINDS: Array<{ value: MemoryKind; label: string; badge: string }> = [
  { value: "decision", label: "Decision", badge: "bg-violet-100 text-violet-800" },
  { value: "fact", label: "Fact", badge: "bg-sky-100 text-sky-800" },
  { value: "preference", label: "Preference", badge: "bg-emerald-100 text-emerald-800" },
  { value: "blocker", label: "Blocker", badge: "bg-amber-100 text-amber-900" },
];
const kindInfo = (kind: string) => KINDS.find((item) => item.value === kind) ?? KINDS[1];
const COLLAPSED_COUNT = 6;

/**
 * "What Mate-E remembers" (build guide, Feature 2): the project summary and every memory
 * item the assistant reads, with add, edit and delete so users can trust and fix it.
 */
export default function ProjectMemoryCard() {
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [items, setItems] = useState<MemoryItem[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [draftKind, setDraftKind] = useState<MemoryKind>("fact");
  const [adding, setAdding] = useState(false);
  const [newContent, setNewContent] = useState("");
  const [newKind, setNewKind] = useState<MemoryKind>("decision");
  const [newAboutUser, setNewAboutUser] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const followUp = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/memory", { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean; project?: ProjectInfo; items?: MemoryItem[] };
      if (data.ok) {
        setProject(data.project ?? null);
        setItems(data.items ?? []);
      } else {
        setItems((current) => current ?? []);
      }
    } catch {
      setItems((current) => current ?? []);
    }
  }, []);

  useEffect(() => {
    void load();
    // The assistant saves memories after it answers, so look again a little later too.
    const onChange = () => {
      void load();
      if (followUp.current) window.clearTimeout(followUp.current);
      followUp.current = window.setTimeout(() => void load(), 8000);
    };
    window.addEventListener(TASKS_CHANGED_EVENT, onChange);
    return () => {
      window.removeEventListener(TASKS_CHANGED_EVENT, onChange);
      if (followUp.current) window.clearTimeout(followUp.current);
    };
  }, [load]);

  async function save(item: MemoryItem) {
    const content = draft.trim();
    if (!content) return;
    setBusy(item.id);
    try {
      const response = await fetch(`/api/memory/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, kind: draftKind }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; item?: MemoryItem; error?: string } | null;
      if (!response.ok || !data?.ok || !data.item) throw new Error(data?.error || "Couldn't save that.");
      setItems((current) => current?.map((entry) => (entry.id === item.id ? data.item! : entry)) ?? null);
      setEditingId(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save that.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(item: MemoryItem) {
    setBusy(item.id);
    setItems((current) => current?.filter((entry) => entry.id !== item.id) ?? null);
    try {
      const response = await fetch(`/api/memory/${item.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      toast("Forgotten.", {
        action: {
          label: "Undo",
          onClick: () => {
            void fetch(`/api/memory/${item.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ restore: true }),
            }).then(() => load());
          },
        },
      });
    } catch {
      toast.error("Couldn't delete that.");
      void load();
    } finally {
      setBusy(null);
    }
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const content = newContent.trim();
    if (!content) return;
    setBusy("new");
    try {
      const response = await fetch("/api/memory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, kind: newKind, aboutUser: newAboutUser, projectId: project?.id }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; item?: MemoryItem; error?: string } | null;
      if (!response.ok || !data?.ok || !data.item) throw new Error(data?.error || "Couldn't save that.");
      setItems((current) => [data.item!, ...(current ?? [])]);
      setNewContent("");
      setNewAboutUser(false);
      setAdding(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save that.");
    } finally {
      setBusy(null);
    }
  }

  async function refreshSummary() {
    setBusy("summary");
    try {
      const response = await fetch("/api/memory/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: project?.id }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; summary?: string; summaryUpdatedAt?: string; error?: string } | null;
      if (!response.ok || !data?.ok || !data.summary) throw new Error(data?.error || "Couldn't update the summary.");
      setProject((current) => (current ? { ...current, summary: data.summary!, summaryUpdatedAt: data.summaryUpdatedAt ?? null } : current));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update the summary.");
    } finally {
      setBusy(null);
    }
  }

  const projectItems = (items ?? []).filter((item) => !item.aboutUser);
  const userItems = (items ?? []).filter((item) => item.aboutUser);
  const ordered = [...projectItems, ...userItems];
  const visible = showAll ? ordered : ordered.slice(0, COLLAPSED_COUNT);

  return (
    <section aria-labelledby="memory-heading" className="ai-card rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 id="memory-heading" className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500"><SectionIcon name="memory" />What Mate-E remembers</h2>
          <p className="mt-1 text-sm text-slate-600">Mate-E reads this before every answer. Fix anything that&apos;s wrong or out of date.</p>
        </div>
        <button
          type="button"
          onClick={() => setAdding((value) => !value)}
          className="rounded-full border border-slate-300 px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50"
        >
          {adding ? "Cancel" : "Add a memory"}
        </button>
      </div>

      <div className="mt-4 rounded-2xl bg-slate-50 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs font-semibold text-slate-700">Project summary</p>
          <button
            type="button"
            onClick={() => void refreshSummary()}
            disabled={busy === "summary"}
            className="text-xs font-medium text-cyan-800 hover:underline disabled:text-slate-400"
          >
            {busy === "summary" ? "Updating…" : project?.summary ? "Update now" : "Write a summary"}
          </button>
        </div>
        {project?.summary ? (
          <>
            <p className="mt-2 text-sm leading-6 text-slate-800">{project.summary}</p>
            {project.summaryUpdatedAt ? (
              <p className="mt-1 text-xs text-slate-500">Updated {new Date(project.summaryUpdatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}. It refreshes nightly as the project changes.</p>
            ) : null}
          </>
        ) : (
          <p className="mt-2 text-sm text-slate-600">No summary yet. Mate-E writes one once the project has some history.</p>
        )}
      </div>

      {adding ? (
        <form onSubmit={(event) => void add(event)} className="mt-4 space-y-2 rounded-2xl border border-slate-200 p-3">
          <label className="sr-only" htmlFor="memory-new">What should Mate-E remember?</label>
          <textarea
            id="memory-new"
            value={newContent}
            onChange={(event) => setNewContent(event.target.value)}
            maxLength={280}
            rows={2}
            placeholder="e.g. We're using the cheaper supplier; budget is capped at $2,000."
            className="w-full resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
          />
          <div className="flex flex-wrap items-center gap-2">
            <KindSelect value={newKind} onChange={setNewKind} label="Kind of memory" />
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input type="checkbox" checked={newAboutUser} onChange={(event) => setNewAboutUser(event.target.checked)} />
              About me (all projects)
            </label>
            <button type="submit" disabled={!newContent.trim() || busy === "new"} className="ml-auto rounded-full bg-slate-950 px-3 py-1.5 text-xs font-medium text-white disabled:bg-slate-300">
              Save
            </button>
          </div>
        </form>
      ) : null}

      {items === null ? (
        <Skeleton label="Loading…" />
      ) : ordered.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600">
          Nothing yet. As you make decisions with Mate-E and finish tasks, it keeps the important points here. You can also add them yourself.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100">
          {visible.map((item) => (
            <li key={item.id} className="py-2.5">
              {editingId === item.id ? (
                <div className="space-y-2">
                  <label className="sr-only" htmlFor={`memory-${item.id}`}>Edit memory</label>
                  <textarea
                    id={`memory-${item.id}`}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    maxLength={280}
                    rows={2}
                    autoFocus
                    className="w-full resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                  <div className="flex items-center gap-2">
                    <KindSelect value={draftKind} onChange={setDraftKind} label="Kind of memory" />
                    <button type="button" onClick={() => setEditingId(null)} className="ml-auto text-xs font-medium text-slate-600 hover:underline">Cancel</button>
                    <button
                      type="button"
                      onClick={() => void save(item)}
                      disabled={!draft.trim() || busy === item.id}
                      className="rounded-xl bg-slate-950 px-3 py-1.5 text-xs font-medium text-white disabled:bg-slate-300"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ) : (
                <div className="group flex items-start gap-3">
                  <span className={`mt-0.5 w-[5.5rem] shrink-0 rounded px-1.5 py-0.5 text-center text-[10px] font-semibold uppercase ${kindInfo(item.kind).badge}`}>{kindInfo(item.kind).label}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-900">{item.content}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {item.aboutUser ? "About you · " : ""}
                      {item.source === "user" ? "Added by you" : "Noted by Mate-E"} · {new Date(item.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                      {item.sourceUrl ? <> · <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-cyan-800 hover:underline">Source: {hostOf(item.sourceUrl)}</a></> : null}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      onClick={() => { setEditingId(item.id); setDraft(item.content); setDraftKind(item.kind); }}
                      className="rounded-full px-2 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                      aria-label={`Edit: ${item.content}`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(item)}
                      disabled={busy === item.id}
                      className="rounded-full px-2 py-0.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                      aria-label={`Forget: ${item.content}`}
                    >
                      Forget
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {ordered.length > COLLAPSED_COUNT ? (
        <button type="button" onClick={() => setShowAll((value) => !value)} className="mt-2 text-xs font-medium text-cyan-800 hover:underline">
          {showAll ? "Show fewer" : `Show all ${ordered.length}`}
        </button>
      ) : null}
    </section>
  );
}

function KindSelect({ value, onChange, label }: { value: MemoryKind; onChange: (value: MemoryKind) => void; label: string }) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value as MemoryKind)}
      aria-label={label}
      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
    >
      {KINDS.map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}
    </select>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "link";
  }
}
