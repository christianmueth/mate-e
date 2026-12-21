"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import HomeClerkAuthControls from "@/components/HomeClerkAuthControls";

type State = "visitor" | "none" | "pending" | "approved";

/** The beta program on the Billing page: enter a beta code to start the free 30 days, or ask to join and wait to be approved. */
export default function BetaProgramCard({ initial }: { initial: State }) {
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");

  async function send(url: string, body?: unknown) {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
    const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; url?: string; state?: "pending" | "approved" } | null;
    if (!response.ok || !data?.ok) throw new Error(data?.error || "That didn't work. Please try again.");
    return data;
  }

  async function startTrial() {
    const { url } = await send("/api/billing/checkout", { beta: true });
    if (!url) throw new Error("Couldn't start your trial. Please try again.");
    window.location.assign(url);
  }

  async function submitCode(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await send("/api/beta", { code: code.trim() });
      setState("approved");
      await startTrial();
      return;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That didn't work. Please try again.");
    }
    setBusy(false);
  }

  async function act() {
    setBusy(true);
    try {
      if (state === "approved") {
        await startTrial();
        return;
      }
      setState((await send("/api/beta")).state ?? "pending");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That didn't work. Please try again.");
    }
    setBusy(false);
  }

  return (
    <section id="beta" aria-labelledby="beta-heading" className="ai-card ai-ring mx-auto w-full max-w-4xl scroll-mt-24 rounded-[2rem] bg-white p-6 text-center shadow-sm sm:p-8">
      <h2 id="beta-heading" className="ai-title mx-auto w-fit pb-1 text-2xl font-semibold tracking-tight">Become a <span className="whitespace-nowrap">Mate-E</span> Beta Tester</h2>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-700 sm:text-base">
        Get 30 days of full Premium access, completely free. No credit card required. All I ask is for your honest feedback.
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-3" aria-live="polite">
        {state === "visitor" ? (
          <HomeClerkAuthControls nextTarget="/billing#beta" startLabel="Create a free account to join" />
        ) : state === "pending" ? (
          <p className="rounded-full bg-teal-50 px-5 py-3 text-sm font-medium text-teal-900">Request received. You&rsquo;ll get an email once you&rsquo;re approved.</p>
        ) : (
          <button type="button" onClick={() => void act()} disabled={busy} className="rounded-full bg-teal-600 px-6 py-3 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-60">
            {state === "approved" ? (busy ? "Opening…" : "Start my free 30 days") : busy ? "Sending…" : "Ask to join"}
          </button>
        )}
      </div>
      {state === "visitor" ? (
        <p className="mt-3 text-sm text-slate-700">Have a beta code? Create your account, then enter it here.</p>
      ) : state !== "approved" ? (
        <form onSubmit={submitCode} className="mx-auto mt-5 max-w-sm">
          <label htmlFor="beta-code" className="text-sm font-medium text-slate-900">Have a beta code? Start right away.</label>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <input id="beta-code" required maxLength={100} autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(event) => setCode(event.target.value)} placeholder="Enter your code" className="min-w-0 flex-1 basis-40 rounded-full border border-slate-300 bg-white px-4 py-2.5 text-sm uppercase text-slate-900 outline-none placeholder:normal-case" />
            <button type="submit" disabled={busy} className="rounded-full border border-teal-300 bg-white px-5 py-2.5 text-sm font-medium text-teal-800 hover:bg-teal-50 disabled:opacity-60">{busy ? "One moment…" : "Use code"}</button>
          </div>
        </form>
      ) : null}
      <p className="mt-3 text-xs text-slate-500">After 30 days you go back to the free plan. You&rsquo;re never charged unless you add a card.</p>
    </section>
  );
}
