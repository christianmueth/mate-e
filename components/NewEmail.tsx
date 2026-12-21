"use client";

import { useState } from "react";
import { toast } from "sonner";
import ContactInput from "@/components/ContactInput";
import EmailComposer from "@/components/EmailComposer";
import SourcesLine, { type WebSource } from "@/components/SourcesLine";
import { FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";

const CHECK_BACK_DAYS = 3;

function changed() {
  window.dispatchEvent(new Event(FOLLOW_UPS_CHANGED_EVENT));
  window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
}

/** A first name for the greeting and the "Hear back from …" goal, guessed from the address when no name is given. */
function nameFromAddress(address: string) {
  const local = address.split("@")[0] ?? "";
  const first = local.split(/[._+-]/)[0] ?? "";
  return first.length > 1 ? first[0].toUpperCase() + first.slice(1).toLowerCase() : "";
}

/**
 * "Write an email" on the Do page: who it's to and what it's about, then Mate-E drafts it (or the
 * user writes it). It opens in the composer: send from Gmail now or later, open the
 * draft in Gmail, or save it to capture briefings. "Remind me if they don't reply" starts waiting on them, with a goal to show for it.
 */
export default function NewEmail({ canSend, gmailAccount, sendHint, onClose }: { canSend: boolean; gmailAccount?: string | null; sendHint: string | null; onClose: () => void }) {
  const [to, setTo] = useState("");
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [draft, setDraft] = useState<{ subject: string; body: string; version: number; sources?: WebSource[] } | null>(null);
  const [busy, setBusy] = useState<"draft" | "track" | null>(null);
  /** Redraft: the fields open again over the draft, to change who it's to or what it says. */
  const [editing, setEditing] = useState(false);

  const contactName = name.trim() || nameFromAddress(to.trim());

  async function makeDraft(event?: React.FormEvent) {
    event?.preventDefault();
    if (about.trim().length < 3) {
      toast.error("Say in a few words what the email is about.");
      return;
    }
    setBusy("draft");
    try {
      const response = await fetch("/api/emails/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: to.trim(), contactName, about, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; subject?: string; body?: string; sources?: WebSource[] } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't draft that.");
      setDraft((current) => ({ subject: data.subject ?? "", body: data.body ?? "", sources: data.sources ?? [], version: (current?.version ?? 0) + 1 }));
      setEditing(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't draft that.");
    } finally {
      setBusy(null);
    }
  }

  function writeMyself() {
    const greet = contactName.split(/\s+/)[0];
    setDraft((current) => ({ subject: current?.subject ?? "", body: current?.body ?? (greet ? `Hi ${greet},\n\n` : ""), version: (current?.version ?? 0) + 1 }));
  }

  async function sentMyself(subject: string) {
    setBusy("track");
    try {
      const response = await fetch("/api/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "track", to: to.trim(), contactName, subject, checkBackDays: CHECK_BACK_DAYS }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; followUp?: { waitUntil: string } } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't save that.");
      const when = data.followUp ? new Date(data.followUp.waitUntil).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "";
      toast.success(`Waiting on ${contactName || to.trim()}. Mate-E will remind you${when ? ` ${when}` : ""} if they don't reply.`);
      changed();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save that.");
    } finally {
      setBusy(null);
    }
  }

  function done() {
    changed();
    onClose();
  }

  const field = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900";

  if (draft && !editing) {
    return (
      <div className="mt-3">
        <div className="flex items-center gap-3 text-xs">
          <button type="button" onClick={() => setEditing(true)} disabled={busy !== null} className="font-medium text-slate-600 hover:underline disabled:opacity-50">
            Redraft…
          </button>
          <button type="button" onClick={onClose} className="ml-auto font-medium text-slate-500 hover:underline">Close</button>
        </div>
        <SourcesLine sources={draft.sources} />
        <EmailComposer
          key={draft.version}
          target={{ standalone: true, ...(contactName ? { contactName } : {}) }}
          initialTo={to.trim()}
          toEditable
          onToChange={(value, picked) => {
            setTo(value);
            if (picked !== null) setName(picked);
          }}
          initialSubject={draft.subject}
          initialBody={draft.body}
          canSend={canSend}
          gmailAccount={gmailAccount}
          toName={contactName}
          sendHint={sendHint}
          checkBack="optional"
          defaultTrack
          defaultCheckBackDays={CHECK_BACK_DAYS}
          onDone={done}
          extra={
            <button
              type="button"
              onClick={() => void sentMyself(draft.subject)}
              disabled={busy !== null || !/@/.test(to)}
              className="rounded-full px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              {busy === "track" ? "Saving…" : "I sent it myself, remind me"}
            </button>
          }
        />
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void makeDraft(event)} className="mt-3 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_12rem]">
        <ContactInput
          value={to}
          onChange={setTo}
          onPick={(contact) => setName(contact.name ?? "")}
          placeholder="To: a name or email"
          ariaLabel="To"
          className={field}
          autoFocus
        />
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder={nameFromAddress(to) || "Their name (optional)"} aria-label="Their name" maxLength={120} className={field} />
      </div>
      <textarea
        value={about}
        onChange={(event) => setAbout(event.target.value)}
        rows={4}
        maxLength={1500}
        placeholder="What should it say? Your points and why, e.g. Ask for the signed contract by Friday; legal needs two days to review it"
        aria-label="What the email is about"
        className={field}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy !== null || about.trim().length < 3} className="rounded-full bg-slate-950 px-4 py-1.5 text-sm font-medium text-white disabled:bg-slate-300 disabled:text-slate-600">
          {busy === "draft" ? (draft ? "Redrafting…" : "Drafting…") : draft ? "Redraft" : "Draft it"}
        </button>
        {draft ? (
          <button type="button" onClick={() => setEditing(false)} disabled={busy !== null} className="rounded-full px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
            Keep this draft
          </button>
        ) : (
          <button type="button" onClick={writeMyself} disabled={busy !== null} className="rounded-full px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
            Write it myself
          </button>
        )}
        <button type="button" onClick={onClose} className="ml-auto text-xs font-medium text-slate-500 hover:underline">Cancel</button>
      </div>
    </form>
  );
}
