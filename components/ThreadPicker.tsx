"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

type ThreadChoice = { threadId: string; subject: string; snippet: string; lastAt: string; messages: number };

const NEW_EMAIL = "";

/**
 * Which Gmail thread a nudge replies in: recent threads with the person (newest first), or a new
 * email. Mate-E starts with a new email unless it knows the thread or one is clearly about this
 * goal (marked suggested); the user can switch any time and the nudge is redrafted.
 */
export default function ThreadPicker({ followUpId, contactName, disabled, onChosen }: { followUpId: string; contactName: string; disabled?: boolean; onChosen: () => void }) {
  const [threads, setThreads] = useState<ThreadChoice[] | null>(null);
  const [selected, setSelected] = useState<string>(NEW_EMAIL);
  const [suggested, setSuggested] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const response = await fetch(`/api/follow-ups/${followUpId}/gmail`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "threads" }) });
        const data = (await response.json().catch(() => null)) as { ok?: boolean; threads?: ThreadChoice[]; selected?: string | null; suggested?: string | null } | null;
        if (!live) return;
        if (!response.ok || !data?.ok) throw new Error();
        setThreads(data.threads ?? []);
        setSelected(data.selected ?? NEW_EMAIL);
        setSuggested(data.suggested ?? null);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [followUpId]);

  async function choose(threadId: string) {
    const previous = selected;
    setSelected(threadId);
    setSaving(true);
    try {
      const response = await fetch(`/api/follow-ups/${followUpId}/gmail`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "choose_thread", threadId: threadId || null }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't switch threads.");
      onChosen();
    } catch (error) {
      setSelected(previous);
      toast.error(error instanceof Error ? error.message : "Couldn't switch threads.");
    } finally {
      setSaving(false);
    }
  }

  if (failed) return null;
  if (!threads) return <p className="mt-2 text-xs text-slate-500">Looking for emails with {contactName}…</p>;

  const current = threads.find((thread) => thread.threadId === selected);
  const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <div className="mt-2">
      <label className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span className="font-medium">Send as</span>
        <select
          value={selected}
          onChange={(event) => void choose(event.target.value)}
          disabled={disabled || saving}
          aria-label={`Email thread with ${contactName}`}
          className="min-w-0 max-w-full flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 disabled:opacity-60 sm:max-w-md"
        >
          {threads.map((thread) => (
            <option key={thread.threadId} value={thread.threadId}>
              Reply in: {thread.subject} · {day(thread.lastAt)}{thread.messages > 1 ? ` · ${thread.messages} emails` : ""}{thread.threadId === suggested ? " · suggested" : ""}
            </option>
          ))}
          <option value={NEW_EMAIL}>New email (no thread)</option>
        </select>
        {saving ? <span className="text-slate-500">Redrafting…</span> : null}
      </label>
      {current?.snippet ? <p className="mt-1 truncate text-xs text-slate-500">Last: {current.snippet}</p> : null}
      {!threads.length ? <p className="mt-1 text-xs text-slate-500">No emails with {contactName} in the last year, so this starts a new one.</p> : null}
    </div>
  );
}
