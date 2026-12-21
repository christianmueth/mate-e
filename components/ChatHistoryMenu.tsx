"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/AppDialog";
import type { ChatSummary } from "@/lib/assistant/chats";

/** "History" on the assistant: open an earlier chat in this project, delete one, or clear them all. */
export default function ChatHistoryMenu({ currentId, disabled, onOpen, onDeleted }: {
  currentId: string | null;
  disabled: boolean;
  onOpen: (chatId: string) => void;
  /** After deleting: the chat that is gone, or "all". */
  onDeleted: (chatId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/assistant/chats", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { ok?: boolean; projectId?: string; chats?: ChatSummary[] }) => {
        if (!data.ok) throw new Error();
        if (cancelled) return;
        setChats(data.chats ?? []);
        setProjectId(data.projectId ?? null);
      })
      .catch(() => {
        if (cancelled) return;
        toast.error("Couldn't load your chats.");
        setOpen(false);
      });
    // The confirm dialog sits outside this menu; using it shouldn't close the list.
    const inDialog = () => Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]'));
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node) && !inDialog()) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && !inDialog() && setOpen(false);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function remove(chat: ChatSummary | "all") {
    const all = chat === "all";
    const confirmed = await confirmDialog({
      title: all ? "Clear all chats in this project?" : `Delete "${chat.title}"?`,
      message: "This can't be undone. Goals, events and anything Mate-E remembered from it stay.",
      confirmLabel: all ? "Clear all" : "Delete",
      tone: "danger",
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const response = await fetch("/api/assistant/chats", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(all ? { projectId, all: true } : { projectId, chat: chat.id }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't delete that.");
      setChats((current) => (all ? [] : (current ?? []).filter((item) => item.id !== chat.id)));
      if (all) setOpen(false);
      onDeleted(all ? "all" : chat.id);
      toast.success(all ? "Chat history cleared." : "Chat deleted.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't delete that.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        disabled={disabled}
        aria-expanded={open}
        title="Chats in this project"
        className="whitespace-nowrap rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        History ▾
      </button>
      {open ? (
        <div className="ai-rise absolute right-0 top-full z-20 mt-2 w-[min(20rem,calc(100vw-6rem))] rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
          {!chats ? (
            <p className="px-3 py-2 text-sm text-slate-500">Loading…</p>
          ) : !chats.length ? (
            <p className="px-3 py-2 text-sm text-slate-600">No chats in this project yet.</p>
          ) : (
            <>
              <ul aria-label="Chats in this project" className="max-h-72 space-y-0.5 overflow-y-auto">
                {chats.map((chat) => (
                  <li key={chat.id} className={`flex items-center rounded-xl ${chat.id === currentId ? "bg-teal-50" : "hover:bg-slate-50"}`}>
                    <button
                      type="button"
                      disabled={busy}
                      aria-current={chat.id === currentId ? "true" : undefined}
                      onClick={() => { setOpen(false); onOpen(chat.id); }}
                      className="min-w-0 flex-1 px-3 py-2 text-left"
                    >
                      <span className="block truncate text-sm font-medium text-slate-900">{chat.title}</span>
                      <span className="block text-xs text-slate-500">
                        {new Date(chat.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {chat.messages} message{chat.messages === 1 ? "" : "s"}
                        {chat.id === currentId ? " · open now" : ""}
                      </span>
                    </button>
                    <button type="button" disabled={busy} onClick={() => void remove(chat)} aria-label={`Delete chat ${chat.title}`} className="mr-1.5 shrink-0 px-2 py-1.5 text-xs text-slate-400 hover:text-rose-700">
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
              <div className="mt-1 border-t border-slate-100 pt-1">
                <button type="button" disabled={busy} onClick={() => void remove("all")} className="w-full px-3 py-2 text-left text-sm font-medium text-rose-700 hover:text-rose-900 disabled:opacity-50">
                  Clear all chat history
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
