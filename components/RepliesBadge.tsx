"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";

const REFRESH_MS = 3 * 60_000;

/**
 * Top-bar badge: replies from people the user is waiting on that they haven't looked at yet.
 * Links to the Waiting on list. Refreshes on page changes, when the tab regains focus, every few
 * minutes, and right away when a reply is handled on the Do page.
 */
export default function RepliesBadge() {
  const pathname = usePathname();
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    if (document.visibilityState === "hidden") return;
    const response = await fetch("/api/follow-ups/alerts", { cache: "no-store" }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as { ok?: boolean; replies?: number } | null;
    if (data?.ok) setCount(data.replies ?? 0);
  }, []);

  useEffect(() => {
    void load();
  }, [load, pathname]);

  useEffect(() => {
    const refresh = () => void load();
    const timer = window.setInterval(refresh, REFRESH_MS);
    window.addEventListener("focus", refresh);
    window.addEventListener(FOLLOW_UPS_CHANGED_EVENT, refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(FOLLOW_UPS_CHANGED_EVENT, refresh);
    };
  }, [load]);

  if (!count) return null;
  const label = count === 1 ? "1 new reply" : `${count} new replies`;
  return (
    <a
      href="/do#follow-ups-heading"
      aria-label={`${label} from people you're waiting on`}
      className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-sm font-medium text-indigo-900 hover:bg-indigo-100"
    >
      <span aria-hidden="true" className="h-2 w-2 rounded-full bg-indigo-600" />
      {label}
    </a>
  );
}
