"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useUser } from "@clerk/nextjs";
import EmailComposer, { PendingEmailNotice, type OutgoingEmail } from "@/components/EmailComposer";
import { formatWhen } from "@/components/WhenPicker";
import { confirmDialog } from "@/components/AppDialog";
import { emailFromNotes, fillRecipientName } from "@/lib/emailText";
import { clerkErrorText, startGoogleConsent } from "@/lib/googleConsent";

type DeckEmailState = { email: OutgoingEmail | null; goalId: string | null; suggestedTo: string | null; contactName: string | null };
type GmailState = {
  access: "allowed" | "upgrade" | "unavailable";
  connection: { status: string; account: string | null } | null;
  scopes: string[];
};

/** Set on the URL Google returns to, so this page finishes connecting Gmail and reopens the email. */
const GMAIL_RETURN_PARAM = "gmail";

/**
 * "Send as email" for an email written by "Draft this": review it, then send it now, at a
 * time you pick, save it to Gmail drafts, or open it in your mail app. Gmail can be connected,
 * reconnected or disconnected right here. Shows a message that's waiting to go out (with
 * Cancel) and when it was sent.
 */
export default function CaptureEmailPanel({ deckId, notes }: { deckId: string; notes: string }) {
  const email = emailFromNotes(notes);
  const { user } = useUser();
  const [state, setState] = useState<DeckEmailState | null>(null);
  const [gmail, setGmail] = useState<GmailState | null>(null);
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const [gmailBusy, setGmailBusy] = useState<"connect" | "disconnect" | null>(null);

  const loadGmail = useCallback(async () => {
    const data = (await fetch("/api/gmail", { cache: "no-store" }).then((response) => response.json()).catch(() => null)) as ({ ok?: boolean } & GmailState) | null;
    if (data?.ok) setGmail({ access: data.access, connection: data.connection, scopes: data.scopes ?? [] });
  }, []);

  const load = useCallback(async () => {
    const emailState = (await fetch(`/api/emails?deckId=${encodeURIComponent(deckId)}`, { cache: "no-store" }).then((response) => response.json()).catch(() => null)) as ({ ok?: boolean } & DeckEmailState) | null;
    if (emailState?.ok) setState(emailState);
  }, [deckId]);

  useEffect(() => {
    if (!email) return;
    void load();
    // Only when the capture changes, not on every edit of its text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckId, load]);

  // Back from Google's consent screen: finish connecting, then reopen the email to send it.
  useEffect(() => {
    if (!email) return;
    let cancelled = false;
    void (async () => {
      const url = new URL(window.location.href);
      if (url.searchParams.get(GMAIL_RETURN_PARAM) === "connected") {
        url.searchParams.delete(GMAIL_RETURN_PARAM);
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
        setGmailBusy("connect");
        try {
          const response = await fetch("/api/gmail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "connect" }) });
          const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
          if (!response.ok || !data?.ok) throw new Error(data?.error || "Gmail wasn't connected.");
          if (!cancelled) {
            toast.success("Gmail connected. You can send this email from your Gmail now.");
            setOpen(true);
          }
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Gmail wasn't connected.");
        } finally {
          if (!cancelled) setGmailBusy(null);
        }
      }
      if (!cancelled) await loadGmail();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadGmail]);

  async function connect() {
    if (!user || !gmail) return;
    setGmailBusy("connect");
    try {
      const path = `${window.location.pathname}${window.location.search ? `${window.location.search}&` : "?"}${GMAIL_RETURN_PARAM}=connected`;
      await startGoogleConsent(user, gmail.scopes, path);
    } catch (error) {
      toast.error(clerkErrorText(error));
      setGmailBusy(null);
    }
  }

  async function disconnect() {
    const confirmed = await confirmDialog({
      title: "Disconnect Gmail?",
      message: "Mate-E stops watching for replies and cancels emails scheduled to send from your Gmail. You can connect again any time.",
      confirmLabel: "Disconnect",
      tone: "danger",
    });
    if (!confirmed) return;
    setGmailBusy("disconnect");
    try {
      const response = await fetch("/api/gmail", { method: "DELETE" });
      if (!response.ok) throw new Error("Couldn't disconnect Gmail.");
      toast.success("Gmail disconnected. To remove Google's permission too, use your Google Account settings.");
      await Promise.all([loadGmail(), load()]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't disconnect Gmail.");
    } finally {
      setGmailBusy(null);
    }
  }

  if (!email) return null;
  const status = gmail?.connection?.status ?? null;
  const connected = status === "active" || status === "error";
  const canSend = gmail?.access === "allowed" && connected;
  const sendHint = gmail?.access === "allowed" && !connected ? "Connect Gmail above to send or schedule this from your Gmail." : null;
  const pending = state?.email && (state.email.status === "scheduled" || state.email.status === "failed") ? state.email : null;
  const sent = state?.email?.status === "sent" ? state.email : null;

  return (
    <section aria-label="Send as email" className="rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-sm text-slate-800">
          {sent
            ? `Sent to ${sent.to} ${formatWhen(sent.sentAt ?? sent.sendAt)}.`
            : "This draft is an email. Review it and send it when you're ready."}
        </p>
        {!open && !pending ? (
          <button type="button" onClick={() => setOpen(true)} className="rounded-full bg-slate-950 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800">
            {sent ? "Send again" : "Send as email"}
          </button>
        ) : null}
      </div>
      <GmailAccessRow gmail={gmail} busy={gmailBusy} onConnect={() => void connect()} onDisconnect={() => void disconnect()} />
      {pending ? <PendingEmailNotice email={pending} onChanged={() => void load()} /> : null}
      {open && !pending ? (
        <EmailComposer
          key={version}
          target={{ deckId }}
          initialTo={email.to ?? state?.suggestedTo ?? ""}
          toEditable
          initialSubject={email.subject}
          initialBody={fillRecipientName(email.body, email.to ? email.toName : state?.contactName)}
          canSend={Boolean(canSend)}
          sendHint={sendHint}
          checkBack={state?.goalId ? "optional" : "none"}
          onDone={(result) => {
            if (result.action === "draft") return;
            setOpen(false);
            setVersion((current) => current + 1);
            void load();
          }}
          extra={<button type="button" onClick={() => setOpen(false)} className="text-xs font-medium text-slate-500 hover:underline">Close</button>}
        />
      ) : null}
      {open && state?.goalId && !pending ? (
        <p className="mt-2 text-xs text-slate-500">
          If you track the reply, it shows under <Link href="/do#follow-ups-heading" className="font-medium underline underline-offset-2">Waiting on</Link>, and Mate-E lets you know when they reply.
        </p>
      ) : null}
    </section>
  );
}

/** Gmail for sending, controlled here: connect, reconnect when permission lapsed, or disconnect. */
function GmailAccessRow({ gmail, busy, onConnect, onDisconnect }: { gmail: GmailState | null; busy: "connect" | "disconnect" | null; onConnect: () => void; onDisconnect: () => void }) {
  if (!gmail || gmail.access === "unavailable") return null;
  const button = "rounded-full border px-3 py-1 text-xs font-medium disabled:opacity-50";
  if (gmail.access === "upgrade") {
    return (
      <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
        Sending from your Gmail is part of Premium. You can still open this email in your mail app.{" "}
        <Link href="/billing" className="font-medium text-teal-800 underline underline-offset-2">See plans</Link>
      </p>
    );
  }
  const status = gmail.connection?.status ?? null;
  if (status === "active" || status === "error") {
    return (
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
        <span>
          <span aria-hidden="true" className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />
          Sends from your Gmail{gmail.connection?.account ? ` (${gmail.connection.account})` : ""}.
        </span>
        <button type="button" onClick={onDisconnect} disabled={busy !== null} className="font-medium text-slate-600 hover:underline disabled:opacity-50">
          {busy === "disconnect" ? "Disconnecting…" : "Disconnect Gmail"}
        </button>
      </p>
    );
  }
  if (status === "needs_auth") {
    return (
      <div role="status" className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <span className="min-w-0 flex-1">Gmail needs your permission again before Mate-E can send from it.</span>
        <button type="button" onClick={onConnect} disabled={busy !== null} className={`${button} border-amber-300 bg-white hover:bg-amber-100`}>
          {busy === "connect" ? "Opening Google…" : "Reconnect Gmail"}
        </button>
        <button type="button" onClick={onDisconnect} disabled={busy !== null} className="px-1 font-medium text-amber-800 hover:underline disabled:opacity-50">Disconnect</button>
      </div>
    );
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
      <span className="min-w-0 flex-1">Connect Gmail to send or schedule this from your own address. Nothing is sent until you press Send.</span>
      <button type="button" onClick={onConnect} disabled={busy !== null} className={`${button} border-slate-300 bg-white text-slate-800 hover:bg-slate-100`}>
        {busy === "connect" ? "Opening Google…" : "Connect Gmail"}
      </button>
    </div>
  );
}
