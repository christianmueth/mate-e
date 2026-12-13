"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { TASKS_CHANGED_EVENT } from "@/components/TaskListCard";
import { FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";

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
  due: boolean;
};

type Draft = { subject: string; message: string; mailto: string | null };

function changed() {
  window.dispatchEvent(new Event(FOLLOW_UPS_CHANGED_EVENT));
  window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
}

/**
 * Follow-ups (build guide, Feature 5): who the user is waiting on. Due ones come first with
 * a drafted nudge the user copies or opens in their mail app. Mate-E never sends it.
 */
export default function FollowUpsCard() {
  const [items, setItems] = useState<FollowUp[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/follow-ups", { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean; followUps?: FollowUp[] };
      if (data.ok) setItems(data.followUps ?? []);
    } catch {
      setItems((current) => current ?? []);
    }
  }, []);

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

  if (!items?.length) return null;
  const due = items.filter((item) => item.due);
  const waiting = items.filter((item) => !item.due);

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
            <Small label="Got a reply" onClick={() => void resolve(item, "replied")} disabled={busy !== null} />
            <Small label="Nudge again in 3 days" onClick={() => void resolve(item, "nudge", 3)} disabled={busy !== null} />
            <Small label="Drop it" onClick={() => void resolve(item, "drop")} disabled={busy !== null} muted />
          </div>
        </div>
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
        <span className="text-xs text-slate-500">{due.length ? `${due.length} to follow up` : `${items.length} waiting`}</span>
      </div>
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
