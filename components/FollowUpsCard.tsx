"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import Skeleton from "@/components/Skeleton";
import SectionIcon from "@/components/SectionIcon";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import WaitOnForm, { FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";
import { useUser } from "@clerk/nextjs";
import { clerkErrorText, startGoogleConsent } from "@/lib/googleConsent";
import EmailComposer, { PendingEmailNotice, type OutgoingEmail } from "@/components/EmailComposer";
import { OpenInGmail, SaveToCaptures } from "@/components/EmailDraftActions";
import WhenPicker, { formatWhen } from "@/components/WhenPicker";
import NewEmail from "@/components/NewEmail";
import ThreadPicker from "@/components/ThreadPicker";
import SourcesLine, { type WebSource } from "@/components/SourcesLine";
import { confirmDialog } from "@/components/AppDialog";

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
type Draft = { subject: string; message: string; tone: Tone; inThread: boolean; instruction: string | null; sources?: WebSource[]; version: number };
type Summary = { summary: string | null; url: string | null; found: boolean };
type GmailState = {
  access: "allowed" | "upgrade" | "unavailable";
  connection: { status: string; account: string | null; lastCheckedAt: string | null; lastError?: string | null; stale: boolean; suggest?: boolean } | null;
  scopes: string[];
};
const GMAIL_RETURN_PARAM = "gmail";

function changed() {
  window.dispatchEvent(new Event(FOLLOW_UPS_CHANGED_EVENT));
  window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
}

/**
 * Email on the Do page (build guide, Feature 5): always shown. "Write an email" drafts a new one
 * (and, with "remind me if they don't reply", starts waiting on the person). Below: new replies,
 * follow-ups due now with a direct nudge in the tone the user picks, who they're still waiting on,
 * and suggestions from sent mail. Each row has one main button; the rest sit in a "⋯" menu.
 * With Gmail connected, emails go out from the user's address when they press Send (or, only if they
 * allowed it in Autopilot settings, when Autopilot sends one it wrote).
 */
export default function FollowUpsCard() {
  const [items, setItems] = useState<FollowUp[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [replies, setReplies] = useState<FollowUp[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [gmail, setGmail] = useState<GmailState | null>(null);
  const [summaries, setSummaries] = useState<Record<string, Summary>>({});
  const [addingWait, setAddingWait] = useState(false);
  // "Draft a reply…": what the user wants to say, per row (open before any draft exists too).
  const [asks, setAsks] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<Record<string, boolean>>({});
  // Which summaries are shown; a closed one stays loaded, so showing it again is instant.
  const [openSummaries, setOpenSummaries] = useState<Record<string, boolean>>({});
  const [picker, setPicker] = useState<{ id: string; kind: "remind" | "sent" } | null>(null);
  const [composing, setComposing] = useState(false);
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
      setBusy((current) => current ?? "check");
      const response = await fetch("/api/gmail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "check" }) }).catch(() => null);
      const data = (await response?.json().catch(() => null)) as { replies?: number; updates?: number } | null;
      setBusy((current) => (current === "check" ? null : current));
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

  async function checkNow() {
    setBusy("check");
    try {
      const response = await fetch("/api/gmail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "check" }) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; checked?: string[]; repliedNames?: string[]; noEmail?: string[]; updates?: number } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't check Gmail.");
      const result = checkResult(data.checked ?? [], data.repliedNames ?? [], data.noEmail ?? [], data.updates ?? 0);
      if (data.repliedNames?.length) toast.success(result);
      else toast.info(result);
      await load();
      changed();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't check Gmail.");
    } finally {
      setBusy(null);
      void loadGmail();
    }
  }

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
    const confirmed = await confirmDialog({
      title: "Disconnect Gmail?",
      message: "Mate-E stops watching for replies and cancels emails scheduled to send from your Gmail. You can connect again any time.",
      confirmLabel: "Disconnect",
      tone: "danger",
    });
    if (!confirmed) return;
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
      setOpenSummaries((current) => ({ ...current, [item.id]: true }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't read that thread.");
    } finally {
      setBusy(null);
    }
  }

  function toggleSummary(item: FollowUp) {
    if (openSummaries[item.id]) setOpenSummaries((current) => ({ ...current, [item.id]: false }));
    else if (summaries[item.id]) setOpenSummaries((current) => ({ ...current, [item.id]: true }));
    else void summarize(item);
  }

  const closeSummary = (id: string) => setOpenSummaries((current) => ({ ...current, [id]: false }));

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

  async function draft(item: FollowUp, tone?: Tone, instruction?: string | null) {
    setBusy(`draft:${item.id}`);
    try {
      const response = await fetch(`/api/follow-ups/${item.id}/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(tone ? { tone } : {}), ...(instruction?.trim() ? { instruction: instruction.trim() } : {}) }),
      });
      const data = (await response.json().catch(() => null)) as ({ ok?: boolean; error?: string } & Omit<Draft, "version">) | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't draft that.");
      setDrafts((current) => ({
        ...current,
        [item.id]: { subject: data.subject, message: data.message, tone: data.tone ?? "direct", inThread: Boolean(data.inThread), instruction: data.instruction ?? null, sources: data.sources ?? [], version: (current[item.id]?.version ?? 0) + 1 },
      }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't draft that.");
    } finally {
      setBusy(null);
    }
  }

  function closeDraft(id: string) {
    setAsking((current) => ({ ...current, [id]: false }));
    setDrafts((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  function composed(item: FollowUp) {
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
    const more: MenuItem[] = [
      ...(!current ? [{ label: "Draft a reply…", onClick: () => setAsking((all) => ({ ...all, [item.id]: true })) }] : []),
      ...(!pending ? [{ label: "Remind me…", onClick: () => setPicker({ id: item.id, kind: "remind" }) }] : []),
      ...(gmailOn && item.contactEmail ? [{ label: openSummaries[item.id] ? "Hide thread summary" : summaries[item.id] ? "Show thread summary" : "Summarize thread", onClick: () => toggleSummary(item) }] : []),
      { label: "Stop waiting", onClick: () => void resolve(item, "drop"), muted: true },
    ];
    return (
      <li key={item.id} className="py-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-slate-950">
              <span className="font-medium">{item.contactName}</span>
              <span className="text-slate-500"> · {item.taskTitle}</span>
            </p>
            <p className={`mt-0.5 text-xs ${item.due && !pending ? "font-medium text-amber-800" : "text-slate-500"}`}>
              {pending && pending.status === "scheduled"
                ? "Nudge scheduled"
                : item.due
                  ? `Waiting since ${since}`
                  : `Reminder ${formatWhen(item.waitUntil)}`}
              {nudged}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {!current && !pending ? (
              <button
                type="button"
                onClick={() => void draft(item)}
                disabled={busy === `draft:${item.id}`}
                className={item.due
                  ? "rounded-full bg-slate-950 px-3 py-1 text-xs font-medium text-white disabled:bg-slate-400"
                  : "rounded-full border border-slate-300 px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"}
              >
                {busy === `draft:${item.id}` ? "Drafting…" : "Draft nudge"}
              </button>
            ) : null}
            <RowMenu label={`More for ${item.contactName}`} items={more} disabled={busy !== null} />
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
        <ThreadSummary summary={openSummaries[item.id] ? summaries[item.id] : undefined} name={item.contactName} onClose={() => closeSummary(item.id)} />
        {asking[item.id] && !current ? (
          <AskBox
            name={item.contactName}
            value={asks[item.id] ?? ""}
            onChange={(value) => setAsks((all) => ({ ...all, [item.id]: value }))}
            onDraft={() => void draft(item, undefined, asks[item.id])}
            onCancel={() => setAsking((all) => ({ ...all, [item.id]: false }))}
            busy={busy === `draft:${item.id}`}
            autoFocus
          />
        ) : null}
        {current ? (
          <div className="mt-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Tone">
              {TONES.map(({ tone, label }) => (
                <button
                  key={tone}
                  type="button"
                  aria-pressed={current.tone === tone}
                  onClick={() => current.tone !== tone && void draft(item, tone, current.instruction)}
                  disabled={busy !== null}
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium disabled:opacity-60 ${current.tone === tone ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
                >
                  {label}
                </button>
              ))}
              {busy === `draft:${item.id}` ? <span className="text-xs text-slate-500">Redrafting…</span> : null}
              <button type="button" onClick={() => closeDraft(item.id)} className="ml-auto text-xs font-medium text-slate-500 hover:underline">Close</button>
            </div>
            <AskBox
              name={item.contactName}
              value={asks[item.id] ?? current.instruction ?? ""}
              onChange={(value) => setAsks((all) => ({ ...all, [item.id]: value }))}
              onDraft={() => void draft(item, current.tone, asks[item.id] ?? current.instruction)}
              busy={busy === `draft:${item.id}`}
              compact
            />
            <SourcesLine sources={current.sources} />
            {item.contactEmail && item.channel === "email" && gmailOn ? (
              <ThreadPicker followUpId={item.id} contactName={item.contactName} disabled={busy !== null} onChosen={() => void draft(item, current.tone, current.instruction)} />
            ) : null}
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
                gmailAccount={gmail?.connection?.account}
                toName={item.contactName}
                sendHint={sendHint}
                checkBack="always"
                onDone={() => composed(item)}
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
                  {item.channel === "email" ? <OpenInGmail email={{ subject: current.subject || `Following up: ${item.taskTitle}`, body: current.message }} account={gmail?.connection?.account} /> : null}
                  {item.channel === "email" ? <SaveToCaptures key={current.version} email={{ subject: current.subject || `Following up: ${item.taskTitle}`, body: current.message }} toName={item.contactName} followUpId={item.id} disabled={busy !== null} /> : null}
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
    <section aria-labelledby="follow-ups-heading" className="ai-card scroll-mt-6 rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 id="follow-ups-heading" className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500"><SectionIcon name="email" />Email</h2>
        {!composing ? (
          <button type="button" onClick={() => setComposing(true)} className="shrink-0 rounded-full bg-slate-950 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800">
            Write an email
          </button>
        ) : null}
      </div>
      <GmailLine
        gmail={gmail}
        busy={busy === "gmail" || busy === "suggest"}
        onConnect={() => void connectGmail()}
        onDisconnect={() => void disconnectGmail()}
        onSuggest={(enabled, scanOnly) => void setSuggest(enabled, scanOnly)}
      />
      {composing ? <NewEmail canSend={gmailOn} gmailAccount={gmail?.connection?.account} sendHint={sendHint} onClose={() => setComposing(false)} /> : null}

      {replies.length ? (
        <Group title="New replies" tone="text-emerald-800">
          {replies.map((item) => (
            <li key={item.id} className="py-3">
              <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 text-sm text-slate-950">
                  <span className="font-medium">{item.contactName}</span>
                  {item.replyKind === "action" ? " asked you to: " : " replied"}
                  {item.replyKind === "action" ? <span className="font-medium">{item.replyNote ?? "reply"}</span> : item.replyNote ? `: ${item.replyNote}` : ""}
                  {item.replyKind === "waiting" && item.expectedBy ? (
                    <span className="text-slate-500"> · check back {new Date(item.expectedBy).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</span>
                  ) : null}
                  <span className="block truncate text-xs text-slate-500">{item.taskTitle}</span>
                  {gmailOn ? (
                    <button
                      type="button"
                      onClick={() => toggleSummary(item)}
                      disabled={busy === `summary:${item.id}`}
                      aria-expanded={Boolean(openSummaries[item.id])}
                      className="mt-0.5 text-xs font-medium text-indigo-800 hover:underline disabled:opacity-60"
                    >
                      {busy === `summary:${item.id}` ? "Summarizing…" : openSummaries[item.id] ? "Hide summary" : "Show thread summary"}
                    </button>
                  ) : null}
                </p>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void replyAction(item, item.replyKind === "action" ? "add_task" : item.replyKind === "waiting" ? "reopen" : "complete_goal")}
                    disabled={busy !== null}
                    className="rounded-full bg-slate-950 px-3 py-1 text-xs font-medium text-white disabled:bg-slate-400"
                  >
                    {item.replyKind === "action" ? "Add as task" : item.replyKind === "waiting" ? "Keep waiting" : "Mark goal done"}
                  </button>
                  <RowMenu
                    label={`More for ${item.contactName}'s reply`}
                    disabled={busy !== null}
                    items={[
                      ...(item.replyKind === "action" || item.replyKind === "waiting" ? [{ label: "Mark goal done", onClick: () => void replyAction(item, "complete_goal") }] : []),
                      { label: "Got it, hide this", onClick: () => void replyAction(item, "dismiss") },
                      ...(item.replyKind === "waiting" ? [] : [{ label: "Not a reply, keep waiting", onClick: () => void replyAction(item, "reopen"), muted: true }]),
                    ]}
                  />
                </div>
              </div>
              <ThreadSummary summary={openSummaries[item.id] ? summaries[item.id] : undefined} name={item.contactName} onClose={() => closeSummary(item.id)} />
            </li>
          ))}
        </Group>
      ) : null}

      <div className="mt-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-500">
            Waiting on{items?.length ? <span className="font-normal"> · {items.length}</span> : null}
          </h3>
          {!addingWait ? (
            <button type="button" onClick={() => setAddingWait(true)} className="text-xs font-medium text-slate-700 hover:text-slate-950 hover:underline">
              + Add
            </button>
          ) : null}
        </div>
        {addingWait ? (
          <WaitOnForm
            onDone={() => {
              setAddingWait(false);
              void load();
              changed();
            }}
            onCancel={() => setAddingWait(false)}
          />
        ) : null}
        <ReplyWatch
          gmail={gmail}
          busy={busy !== null}
          checking={busy === "check"}
          onCheck={() => void checkNow()}
          noEmail={[...due, ...waiting].filter((item) => !item.contactEmail && item.channel === "email").map((item) => item.contactName)}
        />
        {items === null ? (
          <Skeleton label="Loading…" rows={2} className="mt-3" />
        ) : !items.length && !addingWait ? (
          <p className="mt-2 text-sm text-slate-500">
            No one yet. Press + Add, or write an email with &ldquo;remind me if they don&rsquo;t reply&rdquo;.
          </p>
        ) : null}
        {due.length ? <Group title="Follow up now" tone="text-amber-800">{due.map(row)}</Group> : null}
        {waiting.length ? (due.length ? <Group title="Still waiting">{waiting.map(row)}</Group> : <ul className="divide-y divide-slate-100">{waiting.map(row)}</ul>) : null}
      </div>

      {suggestions.length ? (
        <Group title="From your sent mail" tone="text-indigo-900">
          {suggestions.map((item) => (
            <li key={item.id} className="flex items-start gap-2 py-3">
              <p className="min-w-0 flex-1 text-sm text-slate-950">
                <span className="font-medium">{item.contactName || item.contactEmail}</span>
                {item.subject ? <span className="text-slate-500"> · {item.subject}</span> : null}
                <span className="block text-xs text-slate-500">
                  Sent {new Date(item.sentAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}, no reply yet{item.reason ? ` · ${item.reason}` : ""}
                </span>
              </p>
              <div className="flex shrink-0 items-center gap-1">
                <button type="button" onClick={() => void suggestionAction(item, "track")} disabled={busy !== null} className="rounded-full bg-slate-950 px-3 py-1 text-xs font-medium text-white disabled:bg-slate-400">
                  {busy === `track:${item.id}` ? "Tracking…" : "Track"}
                </button>
                <RowMenu
                  label={`More for ${item.contactName || item.contactEmail}`}
                  disabled={busy !== null}
                  items={[
                    { label: "Dismiss", onClick: () => void suggestionAction(item, "dismiss") },
                    { label: "Never suggest this person", onClick: () => void suggestionAction(item, "mute"), muted: true },
                  ]}
                />
              </div>
            </li>
          ))}
        </Group>
      ) : null}

    </section>
  );
}

/**
 * "What should the email say?": the user's points, from which Mate-E drafts a reasoned reply
 * instead of a nudge. Before a draft it's the whole form; with a draft open it's a quiet box to
 * redraft from. Enter drafts; Shift+Enter starts a new line.
 */
function AskBox({ name, value, onChange, onDraft, onCancel, busy, autoFocus, compact }: { name: string; value: string; onChange: (value: string) => void; onDraft: () => void; onCancel?: () => void; busy: boolean; autoFocus?: boolean; compact?: boolean }) {
  const ready = value.trim().length >= 3;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !busy) onDraft();
      }}
      className="mt-2 flex items-start gap-2"
    >
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (ready && !busy) onDraft();
          }
        }}
        rows={compact && !value.includes("\n") ? 1 : 3}
        placeholder={
          compact
            ? "Or tell Mate-E what to say instead…"
            : `What should the email to ${name} say? Your points and why, e.g. Thursday works; we need the signed contract first because legal reviews on Fridays`
        }
        aria-label={`What to say to ${name}`}
        maxLength={1500}
        autoFocus={autoFocus}
        className="min-w-0 flex-1 resize-y rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm leading-6 text-slate-900"
      />
      <button type="submit" disabled={!ready || busy} className="shrink-0 rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50">
        {busy ? "Drafting…" : compact ? "Redraft" : "Draft reply"}
      </button>
      {onCancel ? (
        <button type="button" onClick={onCancel} className="shrink-0 text-xs font-medium text-slate-500 hover:underline">
          Cancel
        </button>
      ) : null}
    </form>
  );
}

function names(list: string[]) {
  const unique = [...new Set(list)];
  if (unique.length <= 2) return unique.join(" and ");
  return `${unique.slice(0, 2).join(", ")} and ${unique.length - 2} more`;
}

/** What "Check now" found, in one line. */
function checkResult(checked: string[], replied: string[], noEmail: string[], updates: number) {
  const missing = noEmail.length ? ` Add an email for ${names(noEmail)} to check them too.` : "";
  if (replied.length) return `${names(replied)} replied. See New replies.`;
  if (!checked.length) return noEmail.length ? `No one to check in Gmail.${missing}` : "No one to check yet.";
  const auto = updates ? " An automatic reply moved a check-back date." : "";
  return `No new replies from ${names(checked)}.${auto}${missing}`;
}

function ago(iso: string | null | undefined) {
  if (!iso) return null;
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/**
 * How the user hears about replies from the people they're waiting on, inside Mate-E only:
 * Gmail is checked every 15 minutes (and when this page opens, or on Check now); replies show
 * under New replies, in the top bar, and once as a notice.
 */
function ReplyWatch({ gmail, busy, checking, onCheck, noEmail }: { gmail: GmailState | null; busy: boolean; checking: boolean; onCheck: () => void; noEmail: string[] }) {
  if (!gmail || gmail.access !== "allowed") return null;
  const status = gmail.connection?.status;
  const missing = noEmail.length ? (
    <span className="block text-slate-500">
      Add an email for {names(noEmail)} to hear when they reply.
    </span>
  ) : null;
  if (status !== "active" && status !== "error") {
    return (
      <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600" role="status">
        {status === "needs_auth" ? "Reply alerts are paused: reconnect Gmail above." : "Reply alerts are off: connect Gmail above and replies show here and in the top bar."}
        {missing}
      </p>
    );
  }
  const last = ago(gmail.connection?.lastCheckedAt);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600" role="status">
      <span className="min-w-0 flex-1">
        {status === "error" ? (
          <span className="font-medium text-amber-900">Couldn&rsquo;t reach Gmail last time. </span>
        ) : (
          <span className="font-medium text-slate-800">Reply alerts on. </span>
        )}
        Replies show here and in the top bar.{last ? ` Checked ${last}.` : ""}
        {missing}
      </span>
      <button type="button" onClick={onCheck} disabled={busy} className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50">
        {checking ? "Checking…" : "Check now"}
      </button>
    </div>
  );
}

function Group({ title, tone = "text-slate-500", children }: { title: string; tone?: string; children: React.ReactNode }) {
  return (
    <div className="mt-4">
      <p className={`text-xs font-semibold ${tone}`}>{title}</p>
      <ul className="divide-y divide-slate-100">{children}</ul>
    </div>
  );
}

type MenuItem = { label: string; onClick: () => void; muted?: boolean };

/** "⋯" menu for a row's less common actions, so each row shows one main button. */
function RowMenu({ label, items, disabled }: { label: string; items: MenuItem[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  if (!items.length) return null;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        disabled={disabled}
        className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
      >
        <span aria-hidden="true" className="text-base leading-none">⋯</span>
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1 shadow-lg">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
              className={`block w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-slate-50 ${item.muted ? "text-slate-500" : "text-slate-900"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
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

function ThreadSummary({ summary, name, onClose }: { summary: Summary | undefined; name: string; onClose: () => void }) {
  if (!summary) return null;
  const close = (
    <button type="button" onClick={onClose} aria-label={`Close summary of the thread with ${name}`} className="shrink-0 text-xs font-medium text-slate-500 hover:text-slate-900 hover:underline">
      Close
    </button>
  );
  if (!summary.found || !summary.summary) {
    return (
      <p className="mt-2 flex items-center gap-2 text-xs text-slate-500">
        <span className="min-w-0 flex-1">No recent emails with {name} in Gmail.</span>
        {close}
      </p>
    );
  }
  return (
    <div className="mt-2 rounded-2xl border border-slate-200 bg-white p-3">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-xs font-semibold text-slate-600">Email thread with {name}</p>
        {close}
      </div>
      <p className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-800">{summary.summary}</p>
      {summary.url ? (
        <a href={summary.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-xs font-medium text-indigo-800 hover:underline">
          Open in Gmail
        </a>
      ) : null}
    </div>
  );
}

/** One quiet line about Gmail: connect, reconnect, or the connected account with its settings in a menu. */
function GmailLine({ gmail, busy, onConnect, onDisconnect, onSuggest }: { gmail: GmailState | null; busy: boolean; onConnect: () => void; onDisconnect: () => void; onSuggest: (enabled: boolean, scanOnly?: boolean) => void }) {
  if (!gmail || gmail.access === "unavailable") return null;
  if (gmail.access === "upgrade") {
    return (
      <p className="mt-1 text-xs text-slate-500">
        Sending from Gmail and reply tracking are part of Premium.{" "}
        <a href="/billing" className="font-medium text-teal-800 hover:underline">See plans</a>
      </p>
    );
  }
  const connection = gmail.connection;
  if (!connection || connection.status === "paused") {
    return (
      <p className="mt-1 text-xs text-slate-500">
        Connect Gmail to send from your address and get told when people reply.{" "}
        <button type="button" onClick={onConnect} disabled={busy} className="font-medium text-slate-900 hover:underline disabled:opacity-50">
          {busy ? "Opening Google…" : "Connect Gmail"}
        </button>
      </p>
    );
  }
  if (connection.status === "needs_auth") {
    return (
      <p className="mt-1 text-xs text-amber-900" role="status">
        Gmail needs your permission again.{" "}
        <button type="button" onClick={onConnect} disabled={busy} className="font-medium hover:underline disabled:opacity-50">Reconnect</button>
        {" · "}
        <button type="button" onClick={onDisconnect} disabled={busy} className="font-medium hover:underline disabled:opacity-50">Disconnect</button>
      </p>
    );
  }
  return (
    <div className="mt-1 flex items-center gap-1 text-xs text-slate-500">
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
      <span className="min-w-0 truncate">
        {connection.account ?? "Gmail"}
      </span>
      <RowMenu
        label="Gmail settings"
        disabled={busy}
        items={[
          ...(connection.suggest
            ? [{ label: "Check sent mail for follow-ups", onClick: () => onSuggest(true, true) }, { label: "Stop suggesting from sent mail", onClick: () => onSuggest(false) }]
            : [{ label: "Suggest follow-ups from sent mail", onClick: () => onSuggest(true) }]),
          { label: "Disconnect Gmail", onClick: onDisconnect, muted: true },
        ]}
      />
    </div>
  );
}
