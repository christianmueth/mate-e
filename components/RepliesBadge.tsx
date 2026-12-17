"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";

const REFRESH_MS = 3 * 60_000;
const ANNOUNCED_KEY = "mate-e:announced-replies";

type Latest = { id: string; contactName: string; kind: string | null; taskTitle: string };

/** Reply ids already shown as a notice in this browser, so each reply is announced once. */
function announced(): string[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(ANNOUNCED_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function remember(ids: string[]) {
  try {
    window.localStorage.setItem(ANNOUNCED_KEY, JSON.stringify(ids.slice(-100)));
  } catch {
    // storage full or blocked: notices may repeat, nothing else breaks
  }
}

/**
 * Top-bar badge: replies from people the user is waiting on that they haven't looked at yet.
 * Links to the Email card on Do. A new reply also pops up once as a notice ("Dana replied about …").
 * Refreshes on page changes, when the tab regains focus, every few minutes, and right away when a
 * reply is handled on the Do page.
 */
export default function RepliesBadge() {
  const pathname = usePathname();
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    if (document.visibilityState === "hidden") return;
    const response = await fetch("/api/follow-ups/alerts", { cache: "no-store" }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as { ok?: boolean; replies?: number; latest?: Latest[] } | null;
    if (!data?.ok) return;
    setCount(data.replies ?? 0);
    const seen = announced();
    const fresh = (data.latest ?? []).filter((item) => !seen.includes(item.id));
    if (!fresh.length) return;
    remember([...seen, ...fresh.map((item) => item.id)]);
    const first = fresh[0];
    const what = first.kind === "action" ? "asked you for something about" : "replied about";
    toast.info(fresh.length === 1 ? `${first.contactName} ${what} "${first.taskTitle}"` : `${first.contactName} and ${fresh.length - 1} more replied`, {
      action: { label: "See", onClick: () => window.location.assign("/do#follow-ups-heading") },
      duration: 10_000,
    });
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
