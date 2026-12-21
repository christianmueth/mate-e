"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { emailAsNotes, gmailComposeUrl, MAX_GMAIL_URL } from "@/lib/emailText";
import { captureHref } from "@/lib/routes";

type EmailText = { to?: string | null; subject: string; body: string };

const pill = "rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100";

/**
 * "Open draft in Gmail": a new tab with Gmail's compose window filled in. It is only a link, so it
 * needs no Gmail permission. An email too long for a link is copied, to be pasted into the window.
 */
export function OpenInGmail({ email, account, className = pill }: { email: EmailText; account?: string | null; className?: string }) {
  const href = gmailComposeUrl(email, account);
  const tooLong = href.length > MAX_GMAIL_URL;

  async function openLong(event: React.MouseEvent) {
    event.preventDefault();
    let copied = true;
    try {
      // Before the new tab takes focus: the browser only lets the page in front use the clipboard.
      await navigator.clipboard.writeText(email.body);
    } catch {
      copied = false;
    }
    if (copied) toast.info("This one is too long to fill in for you, so the text is copied. Paste it into the Gmail draft.");
    else toast.error("This one is too long to fill in for you. Copy the text and paste it into the Gmail draft.");
    window.open(gmailComposeUrl({ ...email, body: "" }, account), "_blank", "noopener");
  }

  return (
    <a
      href={tooLong ? gmailComposeUrl({ ...email, body: "" }, account) : href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={tooLong ? (event) => void openLong(event) : undefined}
      className={className}
    >
      Open draft in Gmail
    </a>
  );
}

/** Keeps a drafted email as a capture briefing. Saving again after an edit updates the same briefing. */
export function SaveToCaptures({ email, toName, followUpId, disabled }: { email: EmailText; toName?: string | null; followUpId?: string; disabled?: boolean }) {
  const router = useRouter();
  const [saved, setSaved] = useState<{ id: string; notes: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const notes = emailAsNotes({ ...email, toName });
  const current = saved?.notes === notes;

  async function save() {
    setSaving(true);
    try {
      const title = email.subject.trim() || `Email to ${toName?.trim() || email.to?.trim() || "someone"}`;
      const response = await fetch(saved ? `/api/captures/${encodeURIComponent(saved.id)}` : "/api/captures", {
        method: saved ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, notes, ...(saved ? {} : { emailDraft: true, ...(followUpId ? { followUpId } : {}) }) }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; id?: string; slug?: string | null; error?: string } | null;
      const id = saved?.id ?? data?.id;
      if (!response.ok || !data?.ok || !id) {
        // The briefing was deleted since: the next press saves a new one.
        if (saved && response.status === 404) setSaved(null);
        throw new Error(data?.error || "Couldn't save that draft.");
      }
      setSaved({ id, notes });
      toast.success(saved ? "Capture briefing updated." : "Saved to capture briefings.", { action: { label: "Open", onClick: () => router.push(captureHref(id, data.slug ?? undefined)) } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save that draft.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <button type="button" onClick={() => void save()} disabled={disabled || saving || current || !email.body.trim()} className={`${pill} disabled:opacity-50`}>
      {saving ? "Saving…" : current ? "Saved to capture briefings" : saved ? "Update capture briefing" : "Save to capture briefings"}
    </button>
  );
}
