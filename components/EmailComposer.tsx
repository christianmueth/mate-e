"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import ContactInput from "@/components/ContactInput";
import { fillRecipientName, hasNamePlaceholder } from "@/lib/emailText";
import WhenPicker, { formatWhen } from "@/components/WhenPicker";

export type OutgoingEmail = {
  id: string;
  followUpId: string | null;
  deckId: string | null;
  to: string;
  subject: string;
  sendAt: string;
  status: string;
  lastError: string | null;
  checkBackDays: number | null;
  sentAt: string | null;
};

export type ComposeResult = { action: "send" | "schedule" | "draft"; email?: OutgoingEmail; followUp?: { id: string; waitUntil: string } | null; url?: string; inThread?: boolean };

const CHECK_BACK_DAYS = [2, 3, 5, 7, 14];

type Props = {
  target: { followUpId: string } | { deckId: string } | { standalone: true; contactName?: string };
  initialTo: string;
  /** False for a follow-up: it goes to the person you're waiting on. */
  toEditable: boolean;
  initialSubject: string;
  /** Replying in an existing Gmail thread: the subject stays "Re: …" so the reply lands there. */
  inThread?: boolean;
  initialBody: string;
  /** Gmail is connected and allowed: Send, Send later and Save to Gmail drafts are offered. */
  canSend: boolean;
  /** Shown instead of the Gmail buttons when sending isn't available. */
  sendHint?: string | null;
  /** Follow-ups always wait again after a send; a drafted email can start a follow-up if it has a goal. */
  checkBack: "always" | "optional" | "none";
  defaultCheckBackDays?: number;
  /** "Remind me if they don't reply" starts ticked (new emails on the Do page). */
  defaultTrack?: boolean;
  onDone: (result: ComposeResult) => void;
  /** Extra buttons, e.g. "I sent it myself". */
  extra?: ReactNode;
  /** The recipient as the user changes it (picked contacts come with their name). */
  onToChange?: (to: string, name: string | null) => void;
};

/**
 * Review and send an email Mate-E drafted. Nothing goes out until the user confirms Send, or
 * picks a time with Send later (which can be canceled until then).
 */
export default function EmailComposer(props: Props) {
  const [to, setTo] = useState(props.initialTo);
  const [subject, setSubject] = useState(props.initialSubject);
  const [body, setBody] = useState(props.initialBody);
  const [checkBackDays, setCheckBackDays] = useState(props.defaultCheckBackDays ?? 3);
  const [track, setTrack] = useState(props.checkBack === "always" || Boolean(props.defaultTrack));
  const [mode, setMode] = useState<"edit" | "confirm" | "later">("edit");
  const [busy, setBusy] = useState<string | null>(null);

  const validTo = /^[^\s@"'(){}<>,;:\\[\]]+@[^\s@"'(){}<>,;:\\[\]]+\.[^\s@"'(){}<>,;:\\[\]]+$/.test(to.trim());
  const ready = validTo && Boolean(subject.trim()) && Boolean(body.trim());
  const mailto = `mailto:${encodeURIComponent(to.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  async function submit(action: "send" | "schedule" | "draft", sendAt?: Date) {
    setBusy(action);
    try {
      const response = await fetch("/api/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          ...props.target,
          to: to.trim(),
          subject,
          body,
          ...(sendAt ? { sendAt: sendAt.toISOString() } : {}),
          checkBackDays: track ? checkBackDays : null,
        }),
      });
      const data = (await response.json().catch(() => null)) as ({ ok?: boolean; error?: string } & ComposeResult) | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't do that. Try again.");
      if (action === "send") {
        toast.success(data.followUp ? `Sent to ${to.trim()}. Mate-E will check back ${new Date(data.followUp.waitUntil).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} if they don't reply.` : `Sent to ${to.trim()}.`);
      } else if (action === "schedule") {
        toast.success(`Scheduled for ${formatWhen(sendAt!)}. You can cancel it until then.`);
      } else {
        toast.success(data.inThread ? "Saved to Gmail drafts, in your thread with them." : "Saved to Gmail drafts.", data.url ? { action: { label: "Open", onClick: () => window.open(data.url, "_blank", "noopener") } } : undefined);
      }
      props.onDone(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't do that. Try again.");
    } finally {
      setBusy(null);
      setMode("edit");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${subject ? `${subject}\n\n` : ""}${body}`);
      toast.success("Copied. Paste it into your message.");
    } catch {
      toast.error("Couldn't copy. Select the text and copy it yourself.");
    }
  }

  const field = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900";
  return (
    <div className="mt-2 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <label className="block text-xs text-slate-600">
        To
        {props.toEditable ? (
          <ContactInput
            value={to}
            onChange={(value) => {
              setTo(value);
              props.onToChange?.(value, null);
            }}
            onPick={(contact) => {
              if (contact.name) setBody((current) => fillRecipientName(current, contact.name));
              props.onToChange?.(contact.email, contact.name);
            }}
            placeholder="A name or email"
            className={field}
          />
        ) : (
          <span className="mt-1 block text-sm text-slate-900">{to}</span>
        )}
      </label>
      <label className="block text-xs text-slate-600">
        Subject
        {props.inThread ? (
          <span className="mt-1 block text-sm text-slate-900">{subject} <span className="text-xs text-slate-500">(replying in your Gmail thread)</span></span>
        ) : (
          <input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={200} className={field} />
        )}
      </label>
      <label className="block text-xs text-slate-600">
        Message
        <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={7} className={`${field} leading-6`} />
        {hasNamePlaceholder(body) ? <NameFill onFill={(name) => setBody((current) => fillRecipientName(current, name))} /> : null}
      </label>

      {props.checkBack !== "none" ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
          {props.checkBack === "optional" ? (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={track} onChange={(event) => setTrack(event.target.checked)} />
              After sending, remind me if they don&rsquo;t reply within
            </label>
          ) : (
            <span>After sending, remind me if no reply within</span>
          )}
          <select
            value={checkBackDays}
            onChange={(event) => setCheckBackDays(Number(event.target.value))}
            disabled={!track}
            aria-label="Days to wait for a reply"
            className="rounded-lg border border-slate-300 bg-white px-1.5 py-0.5 text-xs disabled:opacity-50"
          >
            {CHECK_BACK_DAYS.map((days) => <option key={days} value={days}>{days} days</option>)}
          </select>
        </div>
      ) : null}

      {mode === "confirm" ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2" role="alertdialog" aria-label="Confirm send">
          <span className="text-sm text-slate-900">Send this to <strong>{to.trim()}</strong> now?</span>
          <button type="button" autoFocus onClick={() => void submit("send")} disabled={busy !== null} className="rounded-full bg-slate-950 px-3 py-1 text-xs font-medium text-white disabled:bg-slate-400">
            {busy === "send" ? "Sending…" : "Send"}
          </button>
          <button type="button" onClick={() => setMode("edit")} disabled={busy !== null} className="text-xs font-medium text-slate-600 hover:underline">Back</button>
        </div>
      ) : mode === "later" ? (
        <WhenPicker label={`Send to ${to.trim()} at…`} confirmLabel="Schedule" busy={busy === "schedule"} onPick={(date) => void submit("schedule", date)} onCancel={() => setMode("edit")} />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {props.canSend ? (
            <>
              <button type="button" onClick={() => setMode("confirm")} disabled={!ready || busy !== null} className="rounded-full bg-slate-950 px-3 py-1 text-xs font-medium text-white disabled:bg-slate-400">
                Send now
              </button>
              <button type="button" onClick={() => setMode("later")} disabled={!ready || busy !== null} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50">
                Send later…
              </button>
              <button type="button" onClick={() => void submit("draft")} disabled={!ready || busy !== null} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50">
                {busy === "draft" ? "Saving…" : "Save to Gmail drafts"}
              </button>
            </>
          ) : null}
          {validTo ? (
            <a href={mailto} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100">
              Open in email app
            </a>
          ) : null}
          <button type="button" onClick={() => void copy()} className="rounded-full px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">
            Copy
          </button>
          {props.extra}
          {!props.canSend && props.sendHint ? <p className="w-full text-xs text-slate-500">{props.sendHint}</p> : null}
        </div>
      )}
    </div>
  );
}

/** A message waiting to go out (or that failed): when, and Cancel / Retry. */
export function PendingEmailNotice({ email, onChanged }: { email: OutgoingEmail; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  async function act(action: "cancel" | "retry") {
    setBusy(action);
    try {
      const response = await fetch(`/api/emails/${email.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't update that message.");
      toast.success(action === "cancel" ? "Canceled. It won't be sent." : `Sent to ${email.to}.`);
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update that message.");
      onChanged();
    } finally {
      setBusy(null);
    }
  }
  const failed = email.status === "failed";
  return (
    <div className={`mt-2 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-xs ${failed ? "bg-rose-50 text-rose-900" : "bg-indigo-50 text-indigo-950"}`} role="status">
      <span className="min-w-0 flex-1">
        {failed ? `Not sent to ${email.to}: ${email.lastError ?? "Gmail didn't accept it."}` : `Sending to ${email.to} ${formatWhen(email.sendAt)}: “${email.subject}”`}
      </span>
      {failed ? (
        <button type="button" onClick={() => void act("retry")} disabled={busy !== null} className="rounded-full border border-rose-300 bg-white px-2.5 py-0.5 font-medium hover:bg-rose-100 disabled:opacity-50">
          {busy === "retry" ? "Sending…" : "Retry now"}
        </button>
      ) : null}
      <button type="button" onClick={() => void act("cancel")} disabled={busy !== null} className="px-1 font-medium hover:underline disabled:opacity-50">
        {busy === "cancel" ? "Canceling…" : "Cancel send"}
      </button>
    </div>
  );
}

/** The draft still says "[Name]": type their name once and it goes everywhere it's needed. */
function NameFill({ onFill }: { onFill: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
      Who&apos;s it to? Pick them above, or
      <input
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            if (name.trim()) onFill(name);
          }
        }}
        placeholder="their name"
        aria-label="Their name"
        maxLength={80}
        className="w-32 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
      />
      <button type="button" onClick={() => name.trim() && onFill(name)} disabled={!name.trim()} className="font-medium text-slate-700 hover:underline disabled:opacity-50">
        Fill in [Name]
      </button>
    </span>
  );
}
