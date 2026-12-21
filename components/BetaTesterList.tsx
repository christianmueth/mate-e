"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/AppDialog";

type Tester = { email: string; asked: string; status: "pending" | "approved" | "started"; code?: string | null };

const STATUS = {
  pending: { label: "Waiting for you", tone: "bg-amber-50 text-amber-900" },
  approved: { label: "Approved", tone: "bg-teal-50 text-teal-900" },
  started: { label: "Trial started", tone: "bg-emerald-50 text-emerald-900" },
};

export default function BetaTesterList({ initial, open }: { initial: Tester[]; open: boolean }) {
  const [testers, setTesters] = useState(initial);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function send(action: "approve" | "remove", address: string) {
    setBusy(address);
    try {
      const response = await fetch("/api/admin/beta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, email: address }) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; emailed?: boolean; emailError?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "That didn't work. Please try again.");
      setTesters((current) => {
        const others = current.filter((item) => item.email !== address);
        if (action === "remove") return others;
        const known = current.find((item) => item.email === address);
        return known
          ? current.map((item) => (item === known && item.status === "pending" ? { ...item, status: "approved" } : item))
          : [{ email: address, asked: new Date().toISOString(), status: "approved" }, ...others];
      });
      if (action === "remove") toast.success("Removed.");
      else if (data.emailError) toast.warning(`Approved, but the email didn't send: ${data.emailError}`);
      else toast.success(data.emailed ? "Approved. They've been emailed." : "Approved.");
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That didn't work. Please try again.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (address && (await send("approve", address))) setEmail("");
  }

  async function remove(address: string) {
    if (await confirmDialog({ title: `Remove ${address}?`, message: "They won't be able to start the free trial.", confirmLabel: "Remove", tone: "danger" })) await send("remove", address);
  }

  return (
    <>
      {!open ? (
        <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The beta program is switched off, so nobody can see it or start a trial yet. You can still approve people now; they won&rsquo;t be emailed.
        </p>
      ) : null}
      <form onSubmit={add} className="ai-card rounded-[1.5rem] border border-slate-200 bg-white p-5 shadow-sm">
        <label htmlFor="tester-email" className="text-sm font-semibold text-slate-950">Add someone</label>
        <div className="mt-2 flex flex-wrap gap-2">
          <input id="tester-email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" className="min-w-0 flex-1 basis-56 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none" />
          <button type="submit" disabled={busy !== null} className="rounded-full bg-teal-600 px-5 py-2 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-60">Approve</button>
        </div>
        <p className="mt-2 text-xs text-slate-500">Use the email address they sign in to Mate-E with.</p>
      </form>
      {testers.length ? (
        <ul className="grid grid-cols-1 gap-3">
          {testers.map((tester) => (
            <li key={tester.email} className="ai-card flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="min-w-0 flex-1 basis-48">
                <p className="truncate text-sm font-semibold text-slate-950">{tester.email}</p>
                <p suppressHydrationWarning className="text-xs text-slate-500">Added {new Date(tester.asked).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}{tester.code ? ` with code ${tester.code}` : ""}</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS[tester.status].tone}`}>{STATUS[tester.status].label}</span>
              {tester.status === "pending" ? (
                <button type="button" disabled={busy !== null} onClick={() => void send("approve", tester.email)} className="rounded-full bg-teal-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-700 disabled:opacity-60">{busy === tester.email ? "Approving…" : "Approve"}</button>
              ) : null}
              {tester.status !== "started" ? (
                <button type="button" disabled={busy !== null} onClick={() => void remove(tester.email)} className="rounded-full border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-60">Remove</button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-teal-200 bg-teal-50/40 px-4 py-6 text-center text-sm text-slate-600">Nobody yet. Requests from the Billing page show up here.</p>
      )}
    </>
  );
}
