"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import Skeleton from "@/components/Skeleton";
import { LogoMark } from "@/components/AnimatedLogo";
import ChatHistoryMenu from "@/components/ChatHistoryMenu";
import HandoffSheet from "@/components/HandoffSheet";
import MarkdownText from "@/components/MarkdownText";
import { trackClientEvent } from "@/lib/clientAnalytics";
import { upload } from "@vercel/blob/client";
import { DISCUSS_GOAL_EVENT, TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import type { TutorChatEntitlement } from "@/lib/subscriptionAccess";

type ActionCard = {
  id: string;
  tool: string;
  status: "PROPOSED" | "APPLIED" | "REJECTED" | "UNDONE";
  summary: string;
};

type Suggestion = { title: string; due: string | null; taskId: string | null };

type Turn = {
  id: string;
  message: string;
  reply: string;
  actions: ActionCard[];
  suggestions?: Suggestion[];
  createdAt: string;
  pending?: boolean;
  goalId?: string | null;
  attachments?: Array<{ id?: string; name: string }>;
};

type Focus = { id: string; title: string };
type Attachment = { key: string; name: string; status: "uploading" | "ready"; url?: string };

/** Files the assistant reads, with the type the upload step allows (Windows calls a CSV "Excel"). */
const FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  tab: "text/tab-separated-values",
  json: "application/json",
  txt: "text/plain",
  md: "text/markdown",
};
const MAX_ATTACHMENTS = 3;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

type QuickAction = { label: string; prompt: string };

/** Which chat this tab has open, so going to Plan and back doesn't lose it. */
const OPEN_CHAT_KEY = "mate-e:open-chat";
type OpenChat = { projectId: string; chatId: string };

function readOpenChat(): OpenChat | null {
  try {
    return JSON.parse(window.sessionStorage.getItem(OPEN_CHAT_KEY) ?? "null") as OpenChat | null;
  } catch {
    return null;
  }
}

/**
 * The central assistant on the Do page. Each project has its own chats. Every change the
 * assistant makes appears as a card with Undo; deletes appear as proposals to approve.
 */
export default function AssistantPanel({ quickActions }: { quickActions: QuickAction[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const starterPrompt = searchParams.get("starterPrompt")?.trim() || "";
  const handledStarterRef = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [entitlement, setEntitlement] = useState<TutorChatEntitlement | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [chat, setChat] = useState<OpenChat | null>(null);
  const loadRef = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [turnMenuOpen, setTurnMenuOpen] = useState(false);
  const [handoff, setHandoff] = useState<"plan" | "capture" | null>(null);
  const turnMenuRef = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const focusRef = useRef<Focus | null>(null);
  const turnsRef = useRef<Turn[]>([]);
  useEffect(() => {
    focusRef.current = focus;
    turnsRef.current = turns;
  }, [focus, turns]);
  useEffect(() => {
    if (!turnMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!turnMenuRef.current?.contains(event.target as Node)) setTurnMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setTurnMenuOpen(false);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [turnMenuOpen]);
  const timeZone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  }, []);

  /** Opens a chat; without one, the project's most recent. Only the latest call counts. */
  const loadChat = useCallback(async (wanted: OpenChat | null) => {
    const request = ++loadRef.current;
    setLoading(true);
    try {
      const query = wanted ? `?${new URLSearchParams({ chat: wanted.chatId, project: wanted.projectId })}` : "";
      const response = await fetch(`/api/assistant${query}`, { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean; project?: { id: string }; chatId?: string; turns?: Turn[]; goal?: Focus | null; entitlement?: TutorChatEntitlement; error?: string };
      if (request !== loadRef.current) return;
      if (!data.ok) throw new Error(data.error || "Couldn't load the conversation.");
      setTurns(data.turns || []);
      setFocus(data.goal ?? null);
      setEntitlement(data.entitlement || null);
      if (data.project && data.chatId) setChat({ projectId: data.project.id, chatId: data.chatId });
    } catch (error) {
      if (request === loadRef.current) toast.error(error instanceof Error ? error.message : "Couldn't load the conversation.");
    } finally {
      if (request === loadRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadChat(readOpenChat());
    return () => {
      loadRef.current += 1;
    };
  }, [loadChat]);

  useEffect(() => {
    if (!chat) return;
    try {
      window.sessionStorage.setItem(OPEN_CHAT_KEY, JSON.stringify(chat));
    } catch {
      // Private mode: the most recent chat opens next time.
    }
  }, [chat]);

  /** An empty chat, about a goal or not. Nothing is saved until the first message. */
  const startNewChat = useCallback((about: Focus | null = null) => {
    setTurns([]);
    setFocus(about);
    setChat((current) => (current ? { ...current, chatId: crypto.randomUUID() } : current));
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  // "Discuss" on a goal: a conversation about that goal (a new one, unless this one already is).
  useEffect(() => {
    const onDiscuss = (event: Event) => {
      const detail = (event as CustomEvent<{ goalId?: string; title?: string }>).detail;
      if (!detail?.goalId) return;
      const about = { id: detail.goalId, title: detail.title || "This goal" };
      if (focusRef.current?.id === about.id) {
        inputRef.current?.focus({ preventScroll: true });
      } else if (turnsRef.current.length) {
        startNewChat(about);
      } else {
        setFocus(about);
        inputRef.current?.focus({ preventScroll: true });
      }
      document.getElementById("assistant")?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    window.addEventListener(DISCUSS_GOAL_EVENT, onDiscuss);
    return () => window.removeEventListener(DISCUSS_GOAL_EVENT, onDiscuss);
  }, [startNewChat]);

  /** Upload picked files to storage; the server reads them when the message is sent. */
  async function attach(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (fileRef.current) fileRef.current.value = "";
    if (!picked.length) return;
    if (attachments.length + picked.length > MAX_ATTACHMENTS) {
      toast.error(`Attach up to ${MAX_ATTACHMENTS} files at a time.`);
      return;
    }
    for (const file of picked) {
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
      const contentType = FILE_TYPES[extension];
      if (!contentType) {
        toast.error(`${file.name}: Mate-E reads PDF, Word, PowerPoint, Excel, CSV, JSON and text files.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        toast.error(`${file.name} is over 15MB.`);
        continue;
      }
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setAttachments((current) => [...current, { key, name: file.name, status: "uploading" }]);
      try {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80);
        const blob = await upload(`uploads/assistant/${Date.now()}-${safeName}`, file, { access: "public", contentType, handleUploadUrl: "/api/blob-upload", multipart: file.size > 10 * 1024 * 1024 });
        setAttachments((current) => current.map((item) => (item.key === key ? { ...item, status: "ready", url: blob.url } : item)));
      } catch {
        setAttachments((current) => current.filter((item) => item.key !== key));
        toast.error(`${file.name} didn't upload. Try again.`);
      }
    }
  }

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [turns.length]);

  const uploading = attachments.some((item) => item.status === "uploading");
  const send = useCallback(async (text: string) => {
    const files = attachments.filter((item) => item.status === "ready" && item.url);
    const message = text.trim();
    if ((!message && !files.length) || sending || uploading) return;
    const pendingId = `pending-${Date.now()}`;
    const shown = message || (files.length === 1 ? "Here is a file for this." : "Here are some files for this.");
    setTurns((current) => [...current, { id: pendingId, message: shown, reply: "", actions: [], createdAt: new Date().toISOString(), pending: true, attachments: files.map((item) => ({ name: item.name })) }]);
    setDraft("");
    setSending(true);
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, timeZone, chatId: chat?.chatId, goalId: focus?.id ?? null, attachments: files.map((item) => ({ url: item.url, name: item.name })) }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; turn?: Turn; error?: string; entitlement?: TutorChatEntitlement } | null;
      if (data?.entitlement) setEntitlement(data.entitlement);
      if (!response.ok || !data?.ok || !data.turn) throw new Error(data?.error || "Mate-E couldn't finish that.");
      setTurns((current) => current.map((turn) => (turn.id === pendingId ? data.turn! : turn)));
      setAttachments((current) => current.filter((item) => !files.some((file) => file.key === item.key)));
      if (data.turn.actions.some((action) => action.status === "APPLIED")) notifyChanged(router);
      // The goal's summary is rewritten in the background: show it on the goal once it's ready.
      if (focus) window.setTimeout(() => window.dispatchEvent(new Event(TASKS_CHANGED_EVENT)), 15_000);
    } catch (error) {
      setTurns((current) => current.filter((turn) => turn.id !== pendingId));
      setDraft(message);
      toast.error(error instanceof Error ? error.message : "Mate-E couldn't finish that.");
    } finally {
      setSending(false);
    }
  }, [attachments, chat?.chatId, focus, router, sending, timeZone, uploading]);

  useEffect(() => {
    if (!starterPrompt || loading || entitlement?.locked || handledStarterRef.current === starterPrompt) return;
    handledStarterRef.current = starterPrompt;
    void send(starterPrompt);
  }, [entitlement?.locked, loading, send, starterPrompt]);

  async function changeAction(action: ActionCard, op: "approve" | "reject" | "undo") {
    setBusyActionId(action.id);
    try {
      const response = await fetch(`/api/assistant/actions/${action.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; action?: ActionCard; error?: string } | null;
      if (!response.ok || !data?.ok || !data.action) throw new Error(data?.error || "Couldn't change that.");
      const updated = data.action;
      setTurns((current) => current.map((turn) => ({ ...turn, actions: turn.actions.map((item) => (item.id === updated.id ? updated : item)) })));
      if (op !== "reject") notifyChanged(router);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't change that.");
    } finally {
      setBusyActionId(null);
    }
  }

  async function addSuggestions(turn: Turn, indexes: number[]) {
    setAddingKey(`${turn.id}:${indexes.join(",")}`);
    try {
      const response = await fetch("/api/assistant/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turnId: turn.id, indexes, timeZone }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; added?: Array<{ index: number; taskId: string }>; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't add that goal.");
      const added = new Map((data.added ?? []).map((item) => [item.index, item.taskId]));
      setTurns((current) => current.map((item) => (item.id === turn.id
        ? { ...item, suggestions: item.suggestions?.map((sug, index) => (added.has(index) ? { ...sug, taskId: added.get(index)! } : sug)) }
        : item)));
      if (added.size) {
        window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
        toast.success(added.size === 1 ? "Goal added." : `${added.size} goals added.`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't add that goal.");
    } finally {
      setAddingKey(null);
    }
  }

  const locked = Boolean(entitlement?.locked);

  return (
    <section id="assistant" className="ai-card scroll-mt-6 rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <LogoMark busy={sending} />
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Assistant</p>
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => startNewChat()}
            disabled={loading || sending || (!turns.length && !focus)}
            className="whitespace-nowrap rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            New chat
          </button>
          <ChatHistoryMenu
            currentId={chat?.chatId ?? null}
            disabled={loading || sending}
            onOpen={(chatId) => chat && chatId !== chat.chatId && void loadChat({ ...chat, chatId })}
            onDeleted={(chatId) => {
              if (chatId === "all" || chatId === chat?.chatId) startNewChat();
            }}
          />
        </div>
      </div>
      <p className="mt-2 text-sm text-slate-600">Think it through, then act: it can add and move tasks and book time, with Undo. Attach a spreadsheet, PDF or document to work from it.</p>

      {entitlement ? (
        <div className={locked
          ? "mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          : "mt-4 text-xs text-slate-500"
        }>
          <span>{entitlement.message}</span>
          {locked && !entitlement.premiumActive ? (
            <Link
              href="/billing"
              onClick={() => trackClientEvent("upgrade_clicked", { source: "assistant_limit" })}
              className="ml-3 rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-900 hover:bg-slate-50"
            >
              Upgrade to Premium
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="mt-5 max-h-[min(32rem,calc(100dvh-27rem))] min-h-[7rem] space-y-5 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50 p-4" aria-live="polite">
        {loading ? (
          <Skeleton label="Loading conversation…" rows={2} className="" />
        ) : turns.length === 0 && focus ? (
          <p className="text-sm text-slate-600">
            Talk through &ldquo;{focus.title}&rdquo;: what changed, what to do next, or attach files for it (a spreadsheet to analyse, a document to summarise). Mate-E keeps this goal&rsquo;s summary up to date from what you share, and Autopilot works from it.
          </p>
        ) : turns.length === 0 ? (
          <p className="text-sm text-slate-600">
            Try “Give me ideas to get my first 10 customers”, “I’m stuck on the pricing page, help me think”, or one of the quick actions below.
          </p>
        ) : (
          turns.map((turn) => (
            <div key={turn.id} className="ai-rise space-y-2">
              <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-gradient-to-br from-slate-900 to-teal-800 px-4 py-2 text-sm text-white">
                {turn.message}
                {turn.attachments?.length ? (
                  <span className="mt-1.5 flex flex-wrap gap-1">
                    {turn.attachments.map((file, index) => (
                      <span key={`${file.name}-${index}`} className="rounded-full bg-white/15 px-2 py-0.5 text-xs">
                        <PaperclipIcon /> {file.name}
                      </span>
                    ))}
                  </span>
                ) : null}
              </div>
              {turn.pending ? (
                <p className="flex items-center gap-2 text-sm"><span aria-hidden="true" className="ai-dots"><i /><i /><i /></span><span className="ai-shimmer">Working on it…</span></p>
              ) : (
                <div className="max-w-[92%] space-y-2">
                  {turn.actions.length ? (
                    <ul className="space-y-1.5">
                      {turn.actions.map((action) => (
                        <ActionCardRow key={action.id} action={action} busy={busyActionId === action.id} onChange={(op) => void changeAction(action, op)} />
                      ))}
                    </ul>
                  ) : null}
                  {turn.reply ? <MarkdownText text={turn.reply} className="space-y-2 text-sm leading-6 text-slate-800" /> : null}
                  {turn.suggestions?.length ? (
                    <SuggestionList
                      turn={turn}
                      busyKey={addingKey}
                      disabled={locked}
                      onAdd={(indexes) => void addSuggestions(turn, indexes)}
                    />
                  ) : null}
                </div>
              )}
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {quickActions.map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={() => void send(action.prompt)}
            disabled={sending || locked}
            className="rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {action.label}
          </button>
        ))}
      </div>

      {focus || attachments.length ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
          {focus ? (
            <span className="flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 py-1 pl-3 pr-1 text-teal-950">
              <span className="truncate">About the goal: <span className="font-semibold">{focus.title}</span></span>
              <button type="button" onClick={() => setFocus(null)} aria-label="Stop talking about this goal" title="Talk about the whole project instead" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-teal-800 hover:bg-teal-100">×</button>
            </span>
          ) : null}
          {attachments.map((item) => (
            <span key={item.key} className="flex min-w-0 max-w-full items-center gap-1 rounded-full border border-slate-200 bg-white py-1 pl-2.5 pr-1 text-slate-800">
              <PaperclipIcon />
              <span className="truncate">{item.name}</span>
              {item.status === "uploading" ? <span className="text-slate-500">uploading…</span> : null}
              <button type="button" onClick={() => setAttachments((current) => current.filter((file) => file.key !== item.key))} aria-label={`Remove ${item.name}`} className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100">×</button>
            </span>
          ))}
        </div>
      ) : null}

      <form
        className="mt-3 flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
        }}
      >
        <input ref={fileRef} type="file" multiple hidden accept=".pdf,.docx,.pptx,.xlsx,.csv,.tsv,.json,.txt,.md" onChange={(event) => void attach(event.target.files)} />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={locked || sending || attachments.length >= MAX_ATTACHMENTS}
          aria-label="Attach files"
          title="Attach a spreadsheet, PDF, Word document, slides or notes"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <PaperclipIcon size={18} />
        </button>
        <div className={`ai-composer min-w-0 flex-1 ${sending ? "ai-composer-busy" : ""}`}>
        <textarea
          ref={inputRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send(draft);
            }
          }}
          rows={2}
          disabled={locked}
          placeholder={focus ? `Ask about \u201c${focus.title.slice(0, 40)}${focus.title.length > 40 ? "\u2026" : ""}\u201d, or attach a file…` : "Tell Mate-E what to do…"}
          aria-label="Message Mate-E"
          className="block min-h-[3rem] w-full resize-y rounded-[0.95rem] bg-white px-3 py-2.5 text-sm text-slate-900 outline-none"
        />
        </div>
        <button
          type="submit"
          disabled={sending || locked || uploading || (!draft.trim() && !attachments.some((item) => item.status === "ready"))}
          className="rounded-full bg-slate-950 px-5 py-2.5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {sending ? "Working…" : "Send"}
        </button>
      </form>

      <div ref={turnMenuRef} className="relative mt-2 flex justify-end">
        <button
          type="button"
          onClick={() => setTurnMenuOpen((current) => !current)}
          disabled={locked || sending || !turns.some((turn) => !turn.pending)}
          aria-expanded={turnMenuOpen}
          title={turns.length ? "Turn this conversation into a plan or a capture" : "Talk with Mate-E first"}
          className="rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Turn into… ▾
        </button>
        {turnMenuOpen ? (
          <div className="absolute bottom-full right-0 z-20 mb-2 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1 shadow-lg" role="menu">
            {([
              ["plan", "Make a plan from this conversation", "Opens in Plan after you check the draft"],
              ["capture", "Make a capture briefing from this conversation", "Saved to Capture briefings after you check the draft"],
            ] as const).map(([type, title, detail]) => (
              <button
                key={type}
                type="button"
                role="menuitem"
                onClick={() => { setTurnMenuOpen(false); setHandoff(type); }}
                className="block w-full rounded-xl px-3 py-2 text-left hover:bg-slate-50"
              >
                <span className="block text-sm font-medium text-slate-900">{title}</span>
                <span className="block text-xs text-slate-500">{detail}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {handoff ? <HandoffSheet type={handoff} timeZone={timeZone} chatId={chat?.chatId ?? null} onClose={() => setHandoff(null)} /> : null}
    </section>
  );
}

function PaperclipIcon({ size = 12 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline-block shrink-0 align-[-2px]">
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

function notifyChanged(router: ReturnType<typeof useRouter>) {
  window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
  router.refresh();
}

function ActionCardRow({ action, busy, onChange }: { action: ActionCard; busy: boolean; onChange: (op: "approve" | "reject" | "undo") => void }) {
  const tone = action.status === "PROPOSED"
    ? "border-amber-200 bg-amber-50"
    : action.status === "APPLIED"
      ? "border-cyan-200 bg-white"
      : "border-slate-200 bg-slate-100";
  return (
    <li className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm ${tone}`}>
      <span className={action.status === "UNDONE" || action.status === "REJECTED" ? "text-slate-500 line-through" : "text-slate-900"}>
        {action.status === "PROPOSED" ? "Needs your OK: " : ""}
        {action.summary}
      </span>
      <span className="flex shrink-0 gap-1.5">
        {action.status === "APPLIED" ? (
          <button type="button" disabled={busy} onClick={() => onChange("undo")} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50">
            Undo
          </button>
        ) : action.status === "PROPOSED" ? (
          <>
            <button type="button" disabled={busy} onClick={() => onChange("approve")} className="rounded-full bg-slate-950 px-3 py-1 text-xs font-medium text-white disabled:opacity-50">
              Approve
            </button>
            <button type="button" disabled={busy} onClick={() => onChange("reject")} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50">
              Dismiss
            </button>
          </>
        ) : (
          <span className="text-xs text-slate-500">{action.status === "UNDONE" ? "Undone" : "Dismissed"}</span>
        )}
      </span>
    </li>
  );
}

function SuggestionList({ turn, busyKey, disabled, onAdd }: { turn: Turn; busyKey: string | null; disabled: boolean; onAdd: (indexes: number[]) => void }) {
  const suggestions = turn.suggestions ?? [];
  const open = suggestions.map((item, index) => (item.taskId ? -1 : index)).filter((index) => index >= 0);
  const busy = Boolean(busyKey?.startsWith(`${turn.id}:`));
  return (
    <div className="rounded-xl border border-teal-200 bg-white p-2.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <p className="text-xs font-semibold text-teal-900">Suggested goals</p>
        {open.length > 1 ? (
          <button type="button" disabled={busy || disabled} onClick={() => onAdd(open)} className="rounded-full px-2 py-0.5 text-xs font-medium text-teal-800 hover:bg-teal-50 disabled:opacity-50">
            Add all
          </button>
        ) : null}
      </div>
      <ul className="mt-1.5 space-y-1">
        {suggestions.map((item, index) => (
          <li key={`${item.title}-${index}`} className="flex items-center justify-between gap-2 rounded-lg px-1 py-1 text-sm">
            <span className={item.taskId ? "text-slate-500" : "text-slate-900"}>
              {item.title}
              {item.due ? <span className="ml-1.5 text-xs text-slate-500">· due {new Date(`${item.due}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span> : null}
            </span>
            {item.taskId ? (
              <span className="shrink-0 text-xs font-medium text-emerald-700">Added ✓</span>
            ) : (
              <button
                type="button"
                disabled={busy || disabled}
                onClick={() => onAdd([index])}
                aria-label={`Add goal ${item.title}`}
                className="shrink-0 rounded-full bg-teal-700 px-3 py-1 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {busyKey === `${turn.id}:${index}` ? "Adding…" : "+ Add"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
