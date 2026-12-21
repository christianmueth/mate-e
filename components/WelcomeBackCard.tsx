"use client";

import Skeleton from "@/components/Skeleton";
import { useEffect, useState } from "react";

/**
 * Welcome-back recap (build guide, Feature 2): shown on the Do page when the project was
 * untouched for a week or more. Three lines: where things stand, what changed, next step.
 */
export default function WelcomeBackCard({ projectId, since }: { projectId: string; since: string }) {
  const [lines, setLines] = useState<string[] | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "hidden">("loading");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/memory/welcome-back", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId, since }),
        });
        const data = (await response.json().catch(() => null)) as { ok?: boolean; lines?: string[] } | null;
        if (cancelled) return;
        if (response.ok && data?.ok && data.lines?.length) {
          setLines(data.lines);
          setState("ready");
        } else {
          setState("hidden");
        }
      } catch {
        if (!cancelled) setState("hidden");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, since]);

  if (state === "hidden") return null;
  const days = Math.max(7, Math.floor((Date.now() - new Date(since).getTime()) / 86_400_000));
  const labels = ["Where things stand", "What changed", "Next step"];

  return (
    <section aria-label="Welcome back" className="ai-glow rounded-[1.75rem] border border-cyan-200 bg-cyan-50/70 p-5 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold text-cyan-950">Welcome back. It&apos;s been {days} days.</p>
        {state === "ready" ? (
          <button type="button" onClick={() => setState("hidden")} className="text-xs font-medium text-cyan-900 hover:underline">
            Dismiss
          </button>
        ) : null}
      </div>
      {state === "loading" ? (
        <Skeleton label="Catching you up…" rows={1} className="mt-3" rowClassName="h-14" />
      ) : (
        <dl className="mt-3 grid gap-2 sm:grid-cols-3">
          {(lines ?? []).map((line, index) => (
            <div key={index} className="rounded-xl bg-white/80 p-3">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-cyan-800">{labels[index] ?? ""}</dt>
              <dd className="mt-1 text-sm text-slate-900">{line}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
