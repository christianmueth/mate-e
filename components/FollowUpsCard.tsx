"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import { FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";
import { useUser } from "@clerk/nextjs";
import { clerkErrorText, startGoogleConsent } from "@/lib/googleConsent";
import EmailComposer, { PendingEmailNotice, type ComposeResult, type OutgoingEmail } from "@/components/EmailComposer";
import WhenPicker, { formatWhen } from "@/components/WhenPicker";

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
  nudgeCount?: number;
  outgoing?: OutgoingEmail | null;
  replyKind?: string | null;
  replyNote?: string | null;
  expectedBy?: string | null;
  due: boolean;
};

type Suggestion = { id: string; contactName: string | null; contactEmail: string; subject: string | null; reason: string | null; sentAt: string; waitDays: number };

type Tone = "direct" | "friendly" | "firm";
const TONES: Array<{ tone: Tone; label: string }> = [
  { tone: "direct", label: "Direct" },
  { tone: "friendly", label: "Friendly" },
  { tone: "firm", label: "Firm" },
];
type Draft = { subject: string; message: string; mailto: string | null; tone: Tone; inThread: boolean; version: number };
type Summary = { summary: string | null; url: string | null; found: boolean };
type GmailState = {
  access: "allowed" | "upgrade" | "unavailable";
  connection: { status: string; account: string | null; lastCheckedAt: string | null; stale: boolean; suggest?: boolean; alerts?: boolean } | null;
  scopes: string[];
};
const GMAIL_RETURN_PARAM = "gmail";

function changed() {
  window.dispatchEvent(new Event(FOLLOW_UPS_CHANGED_EVENT));
  window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
}

/**
 * Follow-ups (build guide, Feature 5): who the user is waiting on. Due ones come first with
 * a direct nudge drafted in the tone the user picks. The user decides when to be reminded
 * ("Remind me…") and when a nudge goes out: with Gmail connected they can send it now,
 * schedule it, or save it to Gmail drafts; otherwise copy it or open it in their mail app.
 * Gmail also notices replies and summarizes threads.
 */
export default function FollowUpsCard() {
  const [items, setItems] = useState<FollowUp[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [replies, setReplies] = useState<FollowUp[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [gmail, setGmail] = useState<GmailState | null>(null);
  const [summaries, setSummaries] = useState<Record<string, Summary>>({});
  const [picker, setPicker] = useState<{ id: string; kind: "remind" | "sent" } | null>(null);
  const { user } = useUser();

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/follow-ups", { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean; followUps?: FollowUp[]; replies?: FollowUp[]; suggestions?: Suggestion[] };
      if (data.ok) {
        setItems(data.followUps ?? []);
        setReplies(data.replies ?? []);
        setSuggestions(data.suggestions ?? []);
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
      const data = (await response?.json().catch(() => null)) as { replies?: number; updates?: number } | null;
      if (!cancelled && (data?.replies || data?.updates)) {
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

  async function replyAction(item: FollowUp, action: "dismiss" | "reopen" | "complete_goal" | "add_task") {
    setBusy(`${action}:${item.id}`);
    try {
      const response = await fetch(`/api/follow-ups/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; title?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't update that.");
      if (action === "reopen") toast.success(`Waiting on ${item.contactName} again.`);
      if (action === "complete_goal") toast.success(`Done: ${item.taskTitle}.`);
      if (action === "add_task") toast.success(`Added task: ${data.title ?? "reply"}.`);
      setReplies((all) => all.filter((reply) => reply.id !== item.id));
      changed();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update that.");
    } finally {
      setBusy(null);
    }
  }

  async function suggestionAction(item: Suggestion, action: "track" | "dismiss" | "mute") {
    setBusy(`${action}:${item.id}`);
    try {
      const response = await fetch(`/api/follow-up-suggestions/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't update that.");
      const name = item.contactName || item.contactEmail;
      toast.success(action === "track" ? `Waiting on ${name}. Mate-E will remind you if they don't reply.` : action === "mute" ? `Mate-E won't suggest ${name} again.` : "Dismissed.");
      setSuggestions((all) => all.filter((entry) => entry.id !== item.id && (action !== "mute" || entry.contactEmail !== item.contactEmail)));
      if (action === "track") changed();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update that.");
    } finally {
      setBusy(null);
    }
  }

  async function setAlerts(enabled: boolean) {
    setBusy("alerts");
    try {
      const response = await fetch("/api/gmail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "alerts", enabled }) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't update reply alerts.");
      toast.success(enabled ? "Mate-E will email you when someone replies." : "Reply alert emails are off. Replies still show here.");
      await loadGmail();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update reply alerts.");
    } finally {
      setBusy(null);
    }
  }

  async function setSuggest(enabled: boolean, scanOnly = false) {
    setBusy("suggest");
    try {
      const response = await fetch("/api/gmail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(scanOnly ? { action: "scan" } : { action: "suggest", enabled }) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; found?: number } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't update that.");
      if (enabled) toast.success(data.found ? `Found ${data.found === 1 ? "an email" : `${data.found} emails`} that may need a reply.` : "Nothing in your recent sent mail looks like it needs tracking.");
      else toast.success("Suggestions from sent mail are off.");
      await Promise.all([load(), loadGmail()]);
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

  async function draft(item: FollowUp, tone?: Tone) {
    setBusy(`draft:${item.id}`);
    try {
      const response = await fetch(`/api/follow-ups/${item.id}/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(tone ? { tone } : {}) }),
      });
      const data = (await response.json().catch(() => null)) as ({ ok?: boolean; error?: string } & Omit<Draft, "version">) | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't draft that.");
      setDrafts((current) => ({
        ...current,
        [item.id]: { subject: data.subject, message: data.message, mailto: data.mailto, tone: data.tone ?? "direct", inThread: Boolean(data.inThread), version: (current[item.id]?.version ?? 0) + 1 },
      }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't draft that.");
    } finally {
      setBusy(null);
    }
  }

  function closeDraft(id: string) {
    setDrafts((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  function composed(item: FollowUp, result: ComposeResult) {
    if (result.action === "draft") return;
    closeDraft(item.id);
    void load();
    changed();
  }

  async function resolve(item: FollowUp, action: "replied" | "nudge" | "drop" | "reschedule", waitUntil?: Date) {
    setBusy(`${action}:${item.id}`);
    try {
      const response = await fetch(`/api/follow-ups/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(waitUntil ? { waitUntil: waitUntil.toISOString() } : {}) }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; before?: unknown; followUp?: FollowUp } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't update that.");
      if (action !== "reschedule") closeDraft(item.id);
      setPicker(null);
      const when = data.followUp ? formatWhen(data.followUp.waitUntil) : "";
      const message = action === "replied"
        ? `Closed: ${item.contactName} replied.`
        : action === "nudge"
          ? `Noted. Checking back ${when}.`
          : action === "reschedule"
            ? `Mate-E will remind you ${when}.`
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
  const sendHint = gmail?.access !== "allowed"
    ? null
    : gmail.connection?.status === "needs_auth"
      ? "Reconnect Gmail above to send or schedule this from Mate-E."
      : !gmailOn
        ? "Connect Gmail above to send or schedule this from Mate-E."
        : null;
  if (!items?.length && !replies.length && !suggestions.length && !gmailOn) return null;
  const due = (items ?? []).filter((item) => item.due);
  const waiting = (items ?? []).filter((item) => !item.due);

  const row = (item: FollowUp) => {
    const current = drafts[item.id];
    const pending = item.outgoing;
    const since = new Date(item.lastContactAt ?? item.waitUntil).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const nudged = item.nudgeCount ? ` · nudged ${item.nudgeCount === 1 ? "once" : `${item.nudgeCount} times`}` : "";
    const sentMyself = (
      <Small label="I sent it myself…" onClick={() => setPicker({ id: item.id, kind: "sent" })} disabled={busy !== null} />
    );
    return (
      <li key={item.id} className="py-3">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-slate-950">
              <span className="font-medium">{item.contactName}</span> · {item.taskTitle}
            </p>
            <p className={`mt-0.5 text-xs ${item.due && !pending ? "font-medium text-amber-800" : "text-slate-500"}`}>
              {pending && pending.status === "scheduled"
                ? `Nudge scheduled`
                : item.due
                  ? `Follow up now (waiting since ${since})`
                  : `Reminder ${formatWhen(item.waitUntil)}`}
              {nudged}
              {item.contactEmail ? ` · ${item.contactEmail}` : ""}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-1">
            {!current && !pending ? (
              <button
                type="button"
                onClick={() => void draft(item)}
                disabled={busy === `draft:${item.id}`}
                className={item.due
                  ? "rounded-full bg-slate-950 px-2.5 py-1 text-xs font-medium text-white disabled:bg-slate-400"
                  : "rounded-full px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"}
              >
                {busy === `draft:${item.id}` ? "Drafting…" : item.due ? "Draft nudge" : "Nudge now"}
              </button>
            ) : null}
            {gmailOn && item.contactEmail && !summaries[item.id] ? (
              <Small label={busy === `summary:${item.id}` ? "Reading…" : "Summarize thread"} onClick={() => void summarize(item)} disabled={busy !== null} />
            ) : null}
            {!pending ? <Small label="Remind me…" onClick={() => setPicker({ id: item.id, kind: "remind" })} disabled={busy !== null} /> : null}
            <Small label="Got a reply" onClick={() => void resolve(item, "replied")} disabled={busy !== null} />
            <Small label="Drop it" onClick={() => void resolve(item, "drop")} disabled={busy !== null} muted />
          </div>
        </div>
        {(item.replyKind === "waiting" || item.replyKind === "auto_reply") && item.replyNote ? (
          <p className="mt-1 text-xs text-indigo-900">
            <span className="font-medium">{item.replyKind === "auto_reply" ? "Automatic reply" : `${item.contactName} wrote back`}:</span> {item.replyNote}
          </p>
        ) : null}
        {pending ? <PendingEmailNotice email={pending} onChanged={() => { void load(); changed(); }} /> : null}
        {picker?.id === item.id ? (
          <WhenPicker
            label={picker.kind === "remind" ? `Remind me about ${item.contactName} at…` : `You nudged ${item.contactName}. Check back for a reply at…`}
            confirmLabel={picker.kind === "remind" ? "Set reminder" : "Save"}
            busy={busy === `reschedule:${item.id}` || busy === `nudge:${item.id}`}
            onPick={(date) => void resolve(item, picker.kind === "remind" ? "reschedule" : "nudge", date)}
            onCancel={() => setPicker(null)}
          />
        ) : null}
        <ThreadSummary summary={summaries[item.id]} name={item.contactName} />
        {current ? (
          <div className="mt-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Tone">
              <span className="text-xs text-slate-600">Tone</span>
              {TONES.map(({ tone, label }) => (
                <button
                  key={tone}
                  type="button"
                  aria-pressed={current.tone === tone}
                  onClick={() => current.tone !== tone && void draft(item, tone)}
                  disabled={busy !== null}
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium disabled:opacity-60 ${current.tone === tone ? "bg-slate-900 text-white" : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
                >
                  {label}
                </button>
              ))}
              {busy === `draft:${item.id}` ? <span className="text-xs text-slate-500">Redrafting…</span> : null}
              <button type="button" onClick={() => closeDraft(item.id)} className="ml-auto text-xs font-medium text-slate-500 hover:underline">Close</button>
            </div>
            {item.contactEmail && item.channel === "email" ? (
              <EmailComposer
                key={`${item.id}:${current.version}`}
                target={{ followUpId: item.id }}
                initialTo={item.contactEmail}
                toEditable={false}
                initialSubject={current.subject || `Following up: ${item.taskTitle}`}
                inThread={current.inThread}
                initialBody={current.message}
                canSend={gmailOn}
                sendHint={sendHint}
                checkBack="always"
                onDone={(result) => composed(item, result)}
                extra={sentMyself}
              />
            ) : (
              <div className="mt-2 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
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
                  <button type="button" onClick={() => void copy(current.message)} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100">
                    Copy
                  </button>
                  {sentMyself}
                </div>
              </div>
            )}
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
      <GmailBar
        gmail={gmail}
        busy={busy === "gmail" || busy === "suggest" || busy === "alerts"}
        onConnect={() => void connectGmail()}
        onDisconnect={() => void disconnectGmail()}
        onSuggest={(enabled, scanOnly) => void setSuggest(enabled, scanOnly)}
        onAlerts={(enabled) => void setAlerts(enabled)}
      />
      {replies.length ? (
        <div className="mt-3">
          <p className="text-xs font-semibold text-emerald-800">Replied</p>
          <ul className="mt-1 divide-y divide-slate-100">
            {replies.map((item) => (
              <li key={item.id} className="py-2.5">
                <div className="flex flex-wrap items-start gap-2">
                  <p className="w-full min-w-0 text-sm text-slate-950">
                    <span className="font-medium">{item.contactName}</span>
                    {item.replyKind === "action" ? " asked you to: " : " replied"}
                    {item.replyKind === "action" ? <span className="font-medium">{item.replyNote ?? "reply"}</span> : item.replyNote ? `: ${item.replyNote}` : ""}
                    <span className="text-slate-500"> · {item.taskTitle}</span>
                    <span className="block text-xs text-slate-500">
                      Seen in Gmail{item.repliedAt ? ` ${new Date(item.repliedAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}` : ""}. The goal is back on your list until you mark it done.
                    </span>
                  </p>
                  <div className="flex shrink-0 flex-wrap gap-1">
                    {item.replyKind === "action" ? (
                      <button type="button" onClick={() => void replyAction(item, "add_task")} disabled={busy !== null} className="rounded-full bg-slate-950 px-2.5 py-1 text-xs font-medium text-white disabled:bg-slate-400">
                        Add as task
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void replyAction(item, "complete_goal")}
                      disabled={busy !== null}
                      className={item.replyKind === "action" ? "rounded-full px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50" : "rounded-full bg-slate-950 px-2.5 py-1 text-xs font-medium text-white disabled:bg-slate-400"}
                    >
                      Mark goal done
                    </button>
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
      {suggestions.length ? (
        <div className="mt-3">
          <p className="text-xs font-semibold text-indigo-900">From your sent mail</p>
          <ul className="mt-1 divide-y divide-slate-100">
            {suggestions.map((item) => (
              <li key={item.id} className="flex flex-wrap items-start gap-2 py-2.5">
                <p className="min-w-0 flex-1 text-sm text-slate-950">
                  <span className="font-medium">{item.contactName || item.contactEmail}</span>
                  {item.subject ? <> · &ldquo;{item.subject}&rdquo;</> : null}
                  <span className="block text-xs text-slate-500">
                    {item.reason ? `${item.reason}. ` : ""}Sent {new Date(item.sentAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}, no reply yet.
                  </span>
                </p>
                <div className="flex shrink-0 flex-wrap gap-1">
                  <button type="button" onClick={() => void suggestionAction(item, "track")} disabled={busy !== null} className="rounded-full bg-slate-950 px-2.5 py-1 text-xs font-medium text-white disabled:bg-slate-400">
                    {busy === `track:${item.id}` ? "Tracking…" : `Track, nudge in ${item.waitDays} days`}
                  </button>
                  <Small label="Dismiss" onClick={() => void suggestionAction(item, "dismiss")} disabled={busy !== null} />
                  <Small label="Never suggest this person" onClick={() => void suggestionAction(item, "mute")} disabled={busy !== null} muted />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!items?.length && !replies.length && !suggestions.length ? <p className="mt-3 text-sm text-slate-500">No one to wait on right now.</p> : null}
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

function GmailBar({ gmail, busy, onConnect, onDisconnect, onSuggest, onAlerts }: { gmail: GmailState | null; busy: boolean; onConnect: () => void; onDisconnect: () => void; onSuggest: (enabled: boolean, scanOnly?: boolean) => void; onAlerts: (enabled: boolean) => void }) {
  if (!gmail || gmail.access !== "allowed") return null;
  const connection = gmail.connection;
  if (!connection || connection.status === "paused") {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <span className="min-w-0 flex-1">Connect Gmail and Mate-E notices replies for you, summarizes threads, and lets you send or schedule nudges. Nothing is sent unless you press Send.</span>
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
    <div className="mt-1 space-y-0.5 text-xs text-slate-500">
      <p>
        Gmail{connection.account ? ` (${connection.account})` : ""}: watching for replies{checked ? `, last checked ${checked}` : ""}.{" "}
        <button type="button" onClick={onDisconnect} disabled={busy} className="font-medium text-slate-600 hover:underline disabled:opacity-50">Disconnect</button>
      </p>
      <p>
        {connection.alerts === false ? "Reply alerts are off." : "Emailing you when someone you're waiting on replies (not overnight)."}{" "}
        <button type="button" onClick={() => onAlerts(connection.alerts === false)} disabled={busy} className="font-medium text-slate-600 hover:underline disabled:opacity-50">
          {connection.alerts === false ? "Turn on" : "Turn off"}
        </button>
      </p>
      {connection.suggest ? (
        <p>
          Suggesting follow-ups from your sent mail (checked daily).{" "}
          <button type="button" onClick={() => onSuggest(true, true)} disabled={busy} className="font-medium text-slate-600 hover:underline disabled:opacity-50">Check now</button>
          {" · "}
          <button type="button" onClick={() => onSuggest(false)} disabled={busy} className="font-medium text-slate-600 hover:underline disabled:opacity-50">Turn off</button>
        </p>
      ) : (
        <p>
          Want Mate-E to spot sent emails still waiting for an answer?{" "}
          <button type="button" onClick={() => onSuggest(true)} disabled={busy} className="font-medium text-indigo-800 hover:underline disabled:opacity-50">
            {busy ? "Looking…" : "Suggest follow-ups from my sent mail"}
          </button>
        </p>
      )}
    </div>
  );
}
