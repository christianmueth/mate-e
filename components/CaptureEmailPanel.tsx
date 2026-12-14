"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import EmailComposer, { PendingEmailNotice, type OutgoingEmail } from "@/components/EmailComposer";
import { formatWhen } from "@/components/WhenPicker";
import { emailFromNotes } from "@/lib/emailText";

type DeckEmailState = { email: OutgoingEmail | null; goalId: string | null; suggestedTo: string | null; contactName: string | null };
type GmailState = { access: "allowed" | "upgrade" | "unavailable"; connection: { status: string } | null };

/**
 * "Send as email" for an email written by "Draft this": review it, then send it now, at a
 * time you pick, save it to Gmail drafts, or open it in your mail app. Shows a message that's
 * waiting to go out (with Cancel) and when it was sent.
 */
export default function CaptureEmailPanel({ deckId, notes }: { deckId: string; notes: string }) {
  const email = emailFromNotes(notes);
  const [state, setState] = useState<DeckEmailState | null>(null);
  const [gmail, setGmail] = useState<GmailState | null>(null);
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    const [emailState, gmailState] = await Promise.all([
      fetch(`/api/emails?deckId=${encodeURIComponent(deckId)}`, { cache: "no-store" }).then((response) => response.json()).catch(() => null) as Promise<({ ok?: boolean } & DeckEmailState) | null>,
      fetch("/api/gmail", { cache: "no-store" }).then((response) => response.json()).catch(() => null) as Promise<({ ok?: boolean } & GmailState) | null>,
    ]);
    if (emailState?.ok) setState(emailState);
    if (gmailState?.ok) setGmail(gmailState);
  }, [deckId]);

  useEffect(() => {
    if (email) void load();
    // Only when the capture changes, not on every edit of its text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckId, load]);

  if (!email) return null;
  const connected = gmail?.connection?.status === "active" || gmail?.connection?.status === "error";
  const canSend = gmail?.access === "allowed" && connected;
  const sendHint = gmail?.access === "allowed" && !connected ? "Connect Gmail from the Waiting on list on the Do page to send or schedule from Mate-E." : null;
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
      {pending ? <PendingEmailNotice email={pending} onChanged={() => void load()} /> : null}
      {open && !pending ? (
        <EmailComposer
          key={version}
          target={{ deckId }}
          initialTo={state?.suggestedTo ?? ""}
          toEditable
          initialSubject={email.subject}
          initialBody={email.body}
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
          If you track the reply, it shows under <Link href="/do" className="font-medium underline underline-offset-2">Waiting on</Link> and Mate-E reminds you when it&rsquo;s time to nudge.
        </p>
      ) : null}
    </section>
  );
}
