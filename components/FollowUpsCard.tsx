"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import { FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";
import { useUser } from "@clerk/nextjs";
import { clerkErrorText, startGoogleConsent } from "@/lib/googleConsent";

type FollowUp = {
  id: string;
  taskId: string;
  taskTitle: string;
  projectTitle: string;
  contactName: string;
  contactEmail: string | null;
  channel: string;
  waitUntil: string;
  lastContactAt: string | null;
  status: string;
  repliedAt?: string | null;
  due: boolean;
};

type Draft = { subject: string; message: string; mailto: string | null };
type Summary = { summary: string | null; url: string | null; found: boolean };
type GmailState = {
  access: "allowed" | "upgrade" | "unavailable";
  connection: { status: string; account: string | null; lastCheckedAt: string | null; stale: boolean } | null;
  scopes: string[];
};
const GMAIL_RETURN_PARAM = "gmail";

function changed() {
  window.dispatchEvent(new Event(FOLLOW_UPS_CHANGED_EVENT));
  window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
}

/**
 * Follow-ups (build guide, Feature 5): who the user is waiting on. Due ones come first with
 * a drafted nudge the user copies or opens in their mail app. Mate-E never sends it.
 * With Gmail connected (email integration), replies close follow-ups on their own, threads
 * can be summarized, and a nudge can be saved to Gmail drafts.
 */
export default function FollowUpsCard() {
  const [items, setItems] = useState<FollowUp[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [replies, setReplies] = useState<FollowUp[]>([]);
  const [gmail, setGmail] = useState<GmailState | null>(null);
  const [summaries, setSummaries] = useState<Record<string, Summary>>({});
  const [savedDrafts, setSavedDrafts] = useState<Record<string, string>>({});
  const { user } = useUser();

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/follow-ups", { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean; followUps?: FollowUp[]; replies?: FollowUp[] };
      if (data.ok) {
        setItems(data.followUps ?? []);
        setReplies(data.replies ?? []);
      }
    } catch {
      setItems((current) => current ?? []);
    }
  }, []);

  const loadGmail = useCallback(async () => {
    try {
      const response = await fetch("/api/gmail", { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean } & GmailState;
      if (!data.ok) return null;
      setGmail({ access: data.access, connection: data.connection, scopes: data.scopes });
      return data;
    } catch {
      return null;
    }
  }, []);

  // Gmail: finish connecting after Google's consent screen, or look for new replies when stale.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const url = new URL(window.location.href);
      if (url.searchParams.get(GMAIL_RETURN_PARAM) === "connected") {
        url.searchParams.delete(GMAIL_RETURN_PARAM);
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
        setBusy("gmail");
        try {
          const response = await fetch("/api/gmail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "connect" }) });
          const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; replies?: number } | null;
          if (!response.ok || !data?.ok) throw new Error(data?.error || "Gmail wasn't connected.");
          toast.success(data.replies ? `Gmail connected. Found ${data.replies === 1 ? "a reply" : `${data.replies} replies`}.` : "Gmail connected. Mate-E will watch for replies.");
          await load();
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Gmail wasn't connected.");
        } finally {
          setBusy(null);
        }
      }
      const state = await loadGmail();
      if (cancelled || !state?.connection?.stale) return;
      const response = await fetch("/api/gmail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "check" }) }).catch(() => null);
      const data = (await response?.json().catch(() => null)) as { replies?: number } | null;
      if (!cancelled && data?.replies) {
        await load();
        changed();
      }
      if (!cancelled) await loadGmail();
    })();
    return () => {
      cancelled = true;
    };
  }, [load, loadGmail]);

  async function connectGmail() {
    if (!user || !gmail) return;
    setBusy("gmail");
    try {
      const path = `${window.location.pathname}${window.location.search ? `${window.location.search}&` : "?"}${GMAIL_RETURN_PARAM}=connected`;
      await startGoogleConsent(user, gmail.scopes, path);
    } catch (error) {
      toast.error(clerkErrorText(error));
      setBusy(null);
    }
  }

  async function disconnectGmail() {
    setBusy("gmail");
    try {
      const response = await fetch("/api/gmail", { method: "DELETE" });
      if (!response.ok) throw new Error("Couldn't disconnect Gmail.");
      setSummaries({});
      toast.success("Gmail disconnected. To remove Google's permission too, use your Google Account settings.");
      await loadGmail();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't disconnect Gmail.");
    } finally {
      setBusy(null);
    }
  }

  async function summarize(item: FollowUp) {
    setBusy(`summary:${item.id}`);
    try {
      const response = await fetch(`/api/follow-ups/${item.id}/gmail`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "summary" }) });
      const data = (await response.json().catch(() => null)) as ({ ok?: boolean; error?: string } & Summary) | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't read that thread.");
      if (!data.found) toast.message(`No emails with ${item.contactName} in the last 6 months.`);
      setSummaries((current) => ({ ...current, [item.id]: { summary: data.summary, url: data.url, found: data.found } }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't read that thread.");
    } finally {
      setBusy(null);
    }
  }

  async function saveToGmail(item: FollowUp, current: Draft) {
    setBusy(`gmail-draft:${item.id}`);
    try {
      const response = await fetch(`/api/follow-ups/${item.id}/gmail`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_draft", subject: current.subject, message: current.message }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; url?: string; inThread?: boolean } | null;
      if (!response.ok || !data?.ok || !data.url) throw new Error(data?.error || "Couldn't save the draft.");
      setSavedDrafts((all) => ({ ...all, [item.id]: data.url! }));
      toast.success(data.inThread ? "Saved to Gmail drafts, in your thread with them." : "Saved to Gmail drafts.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save the draft.");
    } finally {
      setBusy(null);
    }
  }

  async function replyAction(item: FollowUp, action: "dismiss" | "reopen") {
    setBusy(`${action}:${item.id}`);
    try {
      const response = await fetch(`/api/follow-ups/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't update that.");
      if (action === "reopen") toast.success(`Waiting on ${item.contactName} again.`);
      setReplies((all) => all.filter((reply) => reply.id !== item.id));
      changed();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update that.");
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    void load();
    window.addEventListener(FOLLOW_UPS_CHANGED_EVENT, load);
    window.addEventListener(TASKS_CHANGED_EVENT, load);
    return () => {
      window.removeEventListener(FOLLOW_UPS_CHANGED_EVENT, load);
      window.removeEventListener(TASKS_CHANGED_EVENT, load);
    };
  }, [load]);

  async function draft(item: FollowUp) {
    setBusy(`draft:${item.id}`);
    try {
      const response = await fetch(`/api/follow-ups/${item.id}/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      });
      const data = (await response.json().catch(() => null)) as ({ ok?: boolean; error?: string } & Draft) | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't draft that.");
      setDrafts((current) => ({ ...current, [item.id]: { subject: data.subject, message: data.message, mailto: data.mailto } }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't draft that.");
    } finally {
      setBusy(null);
    }
  }

  async function resolve(item: FollowUp, action: "replied" | "nudge" | "drop", days = 3) {
    setBusy(`${action}:${item.id}`);
    try {
      const response = await fetch(`/api/follow-ups/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, days }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; before?: unknown; followUp?: FollowUp } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't update that.");
      setDrafts((current) => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
      const message = action === "replied"
        ? `Closed: ${item.contactName} replied.`
        : action === "nudge"
          ? `Checking back ${data.followUp ? new Date(data.followUp.waitUntil).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : `in ${days} days`}.`
          : `Stopped waiting on ${item.contactName}.`;
      toast.success(message, {
        action: {
          label: "Undo",
          onClick: () => {
            void fetch(`/api/follow-ups/${item.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "undo", before: data.before }),
            }).then(changed);
          },
        },
      });
      changed();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update that.");
    } finally {
      setBusy(null);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied. Paste it into your message.");
    } catch {
      toast.error("Couldn't copy. Select the text and copy it yourself.");
    }
  }

  const gmailOn = gmail?.connection?.status === "active" || gmail?.connection?.status === "error";
  if (!items?.length && !replies.length) return null;
  const due = (items ?? []).filter((item) => item.due);
  const waiting = (items ?? []).filter((item) => !item.due);

  const row = (item: FollowUp) => {
    const current = drafts[item.id];
    const date = new Date(item.waitUntil).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    return (
      <li key={item.id} className="py-3">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-slate-950">
              <span className="font-medium">{item.contactName}</span> · {item.taskTitle}
            </p>
            <p className={`mt-0.5 text-xs ${item.due ? "font-medium text-amber-800" : "text-slate-500"}`}>
              {item.due ? `Follow up now (waiting since ${new Date(item.lastContactAt ?? item.waitUntil).toLocaleDateString(undefined, { month: "short", day: "numeric" })})` : `Check back ${date}`}
              {item.contactEmail ? ` · ${item.contactEmail}` : ""}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-1">
            {item.due && !current ? (
              <button
                type="button"
                onClick={() => void draft(item)}
                disabled={busy === `draft:${item.id}`}
                className="rounded-full bg-slate-950 px-2.5 py-1 text-xs font-medium text-white disabled:bg-slate-400"
              >
                {busy === `draft:${item.id}` ? "Drafting…" : "Draft follow-up"}
              </button>
            ) : null}
            {gmailOn && item.contactEmail && !summaries[item.id] ? (
              <Small label={busy === `summary:${item.id}` ? "Reading…" : "Summarize thread"} onClick={() => void summarize(item)} disabled={busy !== null} />
            ) : null}
            <Small label="Got a reply" onClick={() => void resolve(item, "replied")} disabled={busy !== null} />
            <Small label="Nudge again in 3 days" onClick={() => void resolve(item, "nudge", 3)} disabled={busy !== null} />
            <Small label="Drop it" onClick={() => void resolve(item, "drop")} disabled={busy !== null} muted />
          </div>
        </div>
        <ThreadSummary summary={summaries[item.id]} name={item.contactName} />
        {current ? (
          <div className="mt-2 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
            {current.subject ? (
              <label className="block text-xs text-slate-600">
                Subject
                <input
                  value={current.subject}
                  onChange={(event) => setDrafts((all) => ({ ...all, [item.id]: { ...current, subject: event.target.value } }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
            ) : null}
            <label className="block text-xs text-slate-600">
              Message
              <textarea
                value={current.message}
                onChange={(event) => setDrafts((all) => ({ ...all, [item.id]: { ...current, message: event.target.value } }))}
                rows={5}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm leading-6 text-slate-900"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void copy(current.subject ? `${current.subject}\n\n${current.message}` : current.message)} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100">
                Copy
              </button>
              {gmailOn && item.contactEmail ? (
                savedDrafts[item.id] ? (
                  <a href={savedDrafts[item.id]} target="_blank" rel="noopener noreferrer" className="rounded-full bg-slate-950 px-3 py-1 text-xs font-medium text-white">
                    Open draft in Gmail
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => void saveToGmail(item, current)}
                    disabled={busy !== null || !current.message.trim()}
                    className="rounded-full bg-slate-950 px-3 py-1 text-xs font-medium text-white disabled:bg-slate-400"
                  >
                    {busy === `gmail-draft:${item.id}` ? "Saving…" : "Save to Gmail drafts"}
                  </button>
                )
              ) : null}
              {item.contactEmail ? (
                <a
                  href={`mailto:${encodeURIComponent(item.contactEmail)}?subject=${encodeURIComponent(current.subject || `Following up: ${item.taskTitle}`)}&body=${encodeURIComponent(current.message)}`}
                  className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100"
                >
                  Open in email
                </a>
              ) : null}
              <span className="text-xs text-slate-500">After you send it:</span>
              <Small label="I sent it, check back in 3 days" onClick={() => void resolve(item, "nudge", 3)} disabled={busy !== null} />
            </div>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <section aria-labelledby="follow-ups-heading" className="rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="follow-ups-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Waiting on</h2>
        <span className="text-xs text-slate-500">{due.length ? `${due.length} to follow up` : items?.length ? `${items.length} waiting` : ""}</span>
      </div>
      <GmailBar gmail={gmail} busy={busy === "gmail"} onConnect={() => void connectGmail()} onDisconnect={() => void disconnectGmail()} />
      {replies.length ? (
        <div className="mt-3">
          <p className="text-xs font-semibold text-emerald-800">Replied</p>
          <ul className="mt-1 divide-y divide-slate-100">
            {replies.map((item) => (
              <li key={item.id} className="py-2.5">
                <div className="flex flex-wrap items-start gap-2">
                  <p className="min-w-0 flex-1 text-sm text-slate-950">
                    <span className="font-medium">{item.contactName}</span> replied · {item.taskTitle}
                    <span className="block text-xs text-slate-500">
                      Seen in Gmail{item.repliedAt ? ` ${new Date(item.repliedAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}` : ""}. The follow-up is closed.
                    </span>
                  </p>
                  <div className="flex shrink-0 flex-wrap gap-1">
                    {gmailOn && !summaries[item.id] ? (
                      <Small label={busy === `summary:${item.id}` ? "Reading…" : "Summarize thread"} onClick={() => void summarize(item)} disabled={busy !== null} />
                    ) : null}
                    <Small label="Got it" onClick={() => void replyAction(item, "dismiss")} disabled={busy !== null} />
                    <Small label="Not a reply, keep waiting" onClick={() => void replyAction(item, "reopen")} disabled={busy !== null} muted />
                  </div>
                </div>
                <ThreadSummary summary={summaries[item.id]} name={item.contactName} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {due.length ? <ul className="mt-2 divide-y divide-slate-100">{due.map(row)}</ul> : null}
      {waiting.length ? (
        <>
          {due.length ? <p className="mt-3 text-xs font-semibold text-slate-500">Still waiting</p> : null}
          <ul className="mt-1 divide-y divide-slate-100">{waiting.map(row)}</ul>
        </>
      ) : null}
    </section>
  );
}

function Small({ label, onClick, disabled, muted }: { label: string; onClick: () => void; disabled?: boolean; muted?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-full px-2.5 py-1 text-xs font-medium hover:bg-slate-100 disabled:opacity-50 ${muted ? "text-slate-500" : "text-slate-800"}`}
    >
      {label}
    </button>
  );
}

function ThreadSummary({ summary, name }: { summary: Summary | undefined; name: string }) {
  if (!summary) return null;
  if (!summary.found || !summary.summary) return <p className="mt-2 text-xs text-slate-500">No recent emails with {name} in Gmail.</p>;
  return (
    <div className="mt-2 rounded-2xl border border-slate-200 bg-white p-3">
      <p className="text-xs font-semibold text-slate-600">Email thread with {name}</p>
      <p className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-800">{summary.summary}</p>
      {summary.url ? (
        <a href={summary.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-xs font-medium text-indigo-800 hover:underline">
          Open in Gmail
        </a>
      ) : null}
    </div>
  );
}

function GmailBar({ gmail, busy, onConnect, onDisconnect }: { gmail: GmailState | null; busy: boolean; onConnect: () => void; onDisconnect: () => void }) {
  if (!gmail || gmail.access !== "allowed") return null;
  const connection = gmail.connection;
  if (!connection || connection.status === "paused") {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <span className="min-w-0 flex-1">Connect Gmail and Mate-E notices replies for you, summarizes threads, and saves nudges to your drafts. It never sends email.</span>
        <button type="button" onClick={onConnect} disabled={busy} className="rounded-full border border-slate-300 bg-white px-3 py-1 font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50">
          {busy ? "Opening Google…" : "Connect Gmail"}
        </button>
      </div>
    );
  }
  if (connection.status === "needs_auth") {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">
        <span className="min-w-0 flex-1">Gmail needs your permission again before Mate-E can watch for replies.</span>
        <button type="button" onClick={onConnect} disabled={busy} className="rounded-full border border-amber-300 bg-white px-3 py-1 font-medium hover:bg-amber-100 disabled:opacity-50">Reconnect</button>
        <button type="button" onClick={onDisconnect} disabled={busy} className="px-1 font-medium text-amber-800 hover:underline disabled:opacity-50">Disconnect</button>
      </div>
    );
  }
  const checked = connection.lastCheckedAt ? new Date(connection.lastCheckedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : null;
  return (
    <p className="mt-1 text-xs text-slate-500">
      Gmail{connection.account ? ` (${connection.account})` : ""}: watching for replies{checked ? `, last checked ${checked}` : ""}.{" "}
      <button type="button" onClick={onDisconnect} disabled={busy} className="font-medium text-slate-600 hover:underline disabled:opacity-50">Disconnect</button>
    </p>
  );
}
