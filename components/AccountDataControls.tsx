"use client";

import { useState } from "react";
import { useClerk } from "@clerk/nextjs";

type Counts = { projects: number; tasks: number; memories: number; decks: number };
const CONFIRM_WORD = "DELETE";

export default function AccountDataControls({ counts, hasSubscription }: { counts: Counts | null; hasSubscription: boolean }) {
  const { signOut } = useClerk();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string[] | null>(null);

  async function deleteAccount() {
    setDeleting(true);
    setError(null);
    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: typed.trim() }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; warnings?: string[] } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Unable to delete your account right now.");
      setDone(data.warnings ?? []);
      // The sign-in was deleted on the server, so signing out here can fail. Always finish with a
      // full page load so no stale session is left behind for the next account in this browser.
      window.setTimeout(() => {
        void signOut()
          .catch(() => undefined)
          .finally(() => window.location.replace("/"));
      }, data.warnings?.length ? 6000 : 2500);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to delete your account right now.");
      setDeleting(false);
    }
  }

  if (done) {
    return (
      <section role="status" className="rounded-[1.75rem] border border-emerald-200 bg-emerald-50 p-6 text-sm text-emerald-950">
        <p className="font-semibold">Your account has been deleted.</p>
        {done.map((warning) => <p key={warning} className="mt-2">{warning}</p>)}
        <p className="mt-2">Signing you out…</p>
      </section>
    );
  }

  return (
    <>
      <section className="ai-card rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-950">Download your data</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">
          One JSON file with your projects, tasks, calendar, follow-ups, memory, captures, boards, flashcards and assistant history.
        </p>
        {counts ? (
          <p className="mt-2 text-xs text-slate-500">
            {counts.projects} projects · {counts.tasks} tasks · {counts.memories} memories · {counts.decks} captures and decks
          </p>
        ) : null}
        <a
          href="/api/account/export"
          download
          className="mt-4 inline-flex rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Download export
        </a>
      </section>

      <section aria-labelledby="delete-heading" className="rounded-[1.75rem] border border-rose-200 bg-white p-6 shadow-sm">
        <h2 id="delete-heading" className="text-lg font-semibold text-rose-900">Delete your account</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">
          Permanently deletes every project, task, event, memory, capture, board and uploaded image, and your sign-in.
          {hasSubscription ? " Your Premium subscription is cancelled immediately." : ""} This can&apos;t be undone, so download your data first if you want a copy.
        </p>
        {!confirmOpen ? (
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="mt-4 rounded-xl border border-rose-300 px-4 py-2 text-sm font-medium text-rose-800 hover:bg-rose-50"
          >
            Delete my account…
          </button>
        ) : (
          <div className="mt-4 space-y-3 rounded-2xl bg-rose-50 p-4">
            <label htmlFor="delete-confirm" className="block text-sm text-rose-950">
              Type <strong>{CONFIRM_WORD}</strong> to confirm.
            </label>
            <input
              id="delete-confirm"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              className="w-48 rounded-xl border border-rose-300 bg-white px-3 py-2 text-sm outline-none focus:border-rose-700"
            />
            {error ? <p role="alert" className="text-sm text-rose-800">{error}</p> : null}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void deleteAccount()}
                disabled={typed.trim() !== CONFIRM_WORD || deleting}
                className="rounded-xl bg-rose-700 px-4 py-2 text-sm font-medium text-white hover:bg-rose-800 disabled:bg-rose-300"
              >
                {deleting ? "Deleting…" : "Delete everything"}
              </button>
              <button
                type="button"
                onClick={() => { setConfirmOpen(false); setTyped(""); setError(null); }}
                disabled={deleting}
                className="rounded-xl px-4 py-2 text-sm font-medium text-slate-700 hover:bg-white"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
