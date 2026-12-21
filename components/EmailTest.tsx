"use client";

import { useState } from "react";

type Result = { ok: boolean; error?: string; missing?: string[]; from?: string | null; to?: string | null; lastScheduledRunAt?: string | null };

/** Only the site's own accounts see this: sends them an email and says exactly what went wrong if it fails. */
export default function EmailTest({ onSent }: { onSent: () => void }) {
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function send() {
    setSending(true);
    setResult(null);
    const response = await fetch("/api/email/test", { method: "POST" }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as Result | null;
    setResult(data ?? { ok: false, error: "The test couldn't run. Try again." });
    setSending(false);
    if (data?.ok) onSent();
  }

  return (
    <div className="mt-5 border-t border-slate-100 pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void send()} disabled={sending} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50">
          {sending ? "Sending…" : "Send me a test email"}
        </button>
        <span className="text-xs text-slate-500">Only you can see this.</span>
      </div>
      {result ? (
        <div role="status" className={`ai-rise mt-3 rounded-2xl border p-3 text-sm ${result.ok ? "border-teal-200 bg-teal-50 text-teal-950" : "border-amber-200 bg-amber-50 text-amber-950"}`}>
          <p className="font-medium">{result.ok ? `Sent to ${result.to}. Check your inbox and spam folder.` : `Not sent: ${result.error}`}</p>
          {result.missing?.length ? <p className="mt-1 text-xs">Missing in Vercel: {result.missing.join(", ")}</p> : null}
          {result.from ? <p className="mt-1 text-xs">Sender: {result.from}</p> : null}
          {"lastScheduledRunAt" in result ? <p className="mt-1 text-xs">Last automatic run: {result.lastScheduledRunAt ? new Date(result.lastScheduledRunAt).toLocaleString() : "never"}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
