"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useUser } from "@clerk/nextjs";
import { toast } from "sonner";
import { clerkErrorText, startGoogleConsent } from "@/lib/googleConsent";
import { CALENDAR_SCOPES } from "@/lib/googleScopes";
import { confirmDialog } from "@/components/AppDialog";

/**
 * Google Calendar bar on the calendar: connect, sync status, sync now, what syncs, and
 * disconnect. Syncs on open when the last sync is a couple of minutes old, and tells the
 * calendar to reload when anything changed.
 */

type Connection = { status: string; lastError: string | null; lastSyncedAt: string | null; pushEnabled: boolean; pullEnabled: boolean } | null;
type SyncSummary = { ok: boolean; status: string; pushed: number; pulled: number; removed: number; error?: string };

const AUTO_SYNC_AFTER_MS = 2 * 60_000;
const RETURN_PARAM = "gcal";

function ago(iso: string | null) {
  if (!iso) return "not yet";
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export default function GoogleCalendarPanel({ onChanged }: { onChanged: () => void | Promise<void> }) {
  const { user } = useUser();
  const [available, setAvailable] = useState(false);
  const [upgrade, setUpgrade] = useState(false);
  const [connection, setConnection] = useState<Connection>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<null | "connect" | "sync" | "disconnect" | "settings">(null);
  const [showSettings, setShowSettings] = useState(false);
  const [, setTick] = useState(0);
  const [keepScopes, setKeepScopes] = useState<string[]>([]);
  const autoSynced = useRef(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/google-calendar", { cache: "no-store" });
    const data = (await response.json().catch(() => null)) as { ok?: boolean; available?: boolean; upgrade?: boolean; connection?: Connection; keepScopes?: string[] } | null;
    if (!response.ok || !data?.ok) return null;
    setAvailable(Boolean(data.available));
    setUpgrade(Boolean(data.upgrade));
    setConnection(data.connection ?? null);
    setKeepScopes(data.keepScopes ?? []);
    setLoaded(true);
    return data;
  }, []);

  const sync = useCallback(async (quiet: boolean) => {
    setBusy("sync");
    try {
      const response = await fetch("/api/google-calendar/sync", { method: "POST" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; sync?: SyncSummary; error?: string } | null;
      if (!response.ok || !data?.ok || !data.sync) throw new Error(data?.error || "Couldn't sync with Google Calendar.");
      const result = data.sync;
      if (result.pushed || result.pulled || result.removed) await onChanged();
      if (!quiet) {
        if (!result.ok && result.status !== "busy") toast.error(result.error || "Couldn't sync with Google Calendar.");
        else toast.success(result.status === "busy" ? "A sync is already running." : "Synced with Google Calendar.");
      }
    } catch (error) {
      if (!quiet) toast.error(error instanceof Error ? error.message : "Couldn't sync with Google Calendar.");
    } finally {
      await refresh();
      setBusy(null);
    }
  }, [onChanged, refresh]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const url = new URL(window.location.href);
      const returned = url.searchParams.get(RETURN_PARAM) === "connected";
      if (returned) {
        url.searchParams.delete(RETURN_PARAM);
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
      const data = await refresh();
      if (cancelled || !data?.available) return;
      if (returned) {
        // Back from Google's consent screen: start syncing.
        setBusy("connect");
        try {
          const response = await fetch("/api/google-calendar/connect", { method: "POST" });
          const result = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; sync?: SyncSummary } | null;
          if (!response.ok || !result?.ok) throw new Error(result?.error || "Google Calendar wasn't connected.");
          toast.success("Google Calendar connected.");
          await onChanged();
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Google Calendar wasn't connected.");
        } finally {
          await refresh();
          setBusy(null);
        }
        return;
      }
      const lastSynced = data.connection?.lastSyncedAt ? new Date(data.connection.lastSyncedAt).getTime() : 0;
      if (data.connection && data.connection.status !== "needs_auth" && !autoSynced.current && Date.now() - lastSynced > AUTO_SYNC_AFTER_MS) {
        autoSynced.current = true;
        await sync(true);
      }
    })();
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on open
  }, []);

  async function connect() {
    if (!user) return;
    setBusy("connect");
    try {
      const path = `${window.location.pathname}${window.location.search ? `${window.location.search}&` : "?"}${RETURN_PARAM}=connected`;
      await startGoogleConsent(user, [...CALENDAR_SCOPES, ...keepScopes], path);
    } catch (error) {
      toast.error(clerkErrorText(error));
      setBusy(null);
    }
  }

  async function updateSettings(patch: { pushEnabled?: boolean; pullEnabled?: boolean }) {
    if (!connection) return;
    setConnection({ ...connection, ...patch });
    setBusy("settings");
    try {
      const response = await fetch("/api/google-calendar", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      if (!response.ok) throw new Error("Couldn't save that setting.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save that setting.");
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    const ok = await confirmDialog({
      title: "Stop syncing with Google Calendar?",
      message: "Google events will be removed from Mate-E. Events already copied to Google stay in Google.",
      confirmLabel: "Stop syncing",
      tone: "danger",
    });
    if (!ok) return;
    setBusy("disconnect");
    try {
      const response = await fetch("/api/google-calendar", { method: "DELETE" });
      if (!response.ok) throw new Error("Couldn't disconnect Google Calendar.");
      setShowSettings(false);
      toast.success("Google Calendar disconnected.");
      await onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't disconnect Google Calendar.");
    } finally {
      await refresh();
      setBusy(null);
    }
  }

  // The plan doesn't include sync: offer Premium, and let a past connection be removed.
  if (loaded && !available && upgrade) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">
        <GoogleMark />
        <p className="min-w-0 flex-1 text-slate-700">
          <span className="font-medium text-slate-900">Google Calendar</span> · Two-way sync with Google Calendar is included with Premium.
          {connection ? " Syncing is paused on your current plan." : ""}
        </p>
        <a href="/billing" className="rounded-full bg-slate-950 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800">See Premium</a>
        {connection ? (
          <button type="button" onClick={() => void disconnect()} disabled={busy !== null} className="text-sm font-medium text-slate-600 hover:text-slate-900 disabled:opacity-60">
            {busy === "disconnect" ? "Disconnecting…" : "Disconnect"}
          </button>
        ) : null}
      </div>
    );
  }

  if (!loaded || !available) return null;

  if (!connection) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">
        <GoogleMark />
        <p className="min-w-0 flex-1 text-slate-700">
          <span className="font-medium text-slate-900">Google Calendar</span> · See your Google events here, and put what you plan in Mate-E on your Google Calendar.
        </p>
        <button type="button" onClick={() => void connect()} disabled={busy !== null || !user} className="rounded-full bg-slate-950 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60">
          {busy === "connect" ? "Opening Google…" : "Connect Google Calendar"}
        </button>
      </div>
    );
  }

  const needsAuth = connection.status === "needs_auth";
  const failed = connection.status === "error";
  return (
    <div className={`mt-3 rounded-2xl border px-3 py-2.5 text-sm ${needsAuth ? "border-amber-200 bg-amber-50" : failed ? "border-rose-200 bg-rose-50" : "border-slate-200 bg-slate-50"}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <GoogleMark />
        <p className="min-w-0 flex-1 text-slate-700" role="status">
          <span className="font-medium text-slate-900">Google Calendar</span>
          {" · "}
          {busy === "connect"
            ? "Connecting…"
            : busy === "sync"
              ? "Syncing…"
              : needsAuth
                ? connection.lastError || "Google needs you to allow calendar access again."
                : failed
                  ? connection.lastError || "The last sync didn't finish."
                  : `Synced ${ago(connection.lastSyncedAt)}`}
        </p>
        {needsAuth ? (
          <button type="button" onClick={() => void connect()} disabled={busy !== null || !user} className="rounded-full bg-slate-950 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60">Reconnect</button>
        ) : (
          <button type="button" onClick={() => void sync(false)} disabled={busy !== null} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-100 disabled:opacity-60">
            {busy === "sync" ? "Syncing…" : "Sync now"}
          </button>
        )}
        <button type="button" onClick={() => setShowSettings((value) => !value)} aria-expanded={showSettings} className="text-sm font-medium text-slate-500 hover:text-slate-900">
          {showSettings ? "Hide settings" : "Settings"}
        </button>
      </div>
      {showSettings ? (
        <div className="mt-3 grid gap-2 border-t border-slate-200 pt-3">
          <label className="flex items-start gap-2 text-slate-700">
            <input type="checkbox" checked={connection.pullEnabled} disabled={busy !== null} onChange={(event) => void updateSettings({ pullEnabled: event.target.checked })} className="mt-0.5" />
            <span><span className="font-medium text-slate-900">Show Google events in Mate-E.</span> Edits and deletions in either place carry over.</span>
          </label>
          <label className="flex items-start gap-2 text-slate-700">
            <input type="checkbox" checked={connection.pushEnabled} disabled={busy !== null} onChange={(event) => void updateSettings({ pushEnabled: event.target.checked })} className="mt-0.5" />
            <span><span className="font-medium text-slate-900">Add Mate-E events to Google Calendar,</span> including work blocks from your plans.</span>
          </label>
          <p className="text-xs text-slate-500">Syncs your primary Google calendar, from a week ago to four months ahead. All-day Google events don&rsquo;t count as busy time when Mate-E plans.</p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void disconnect()} disabled={busy !== null} className="rounded-full border border-rose-200 bg-white px-3 py-1.5 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60">
              {busy === "disconnect" ? "Disconnecting…" : "Disconnect"}
            </button>
            <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-slate-500 underline-offset-4 hover:text-slate-900 hover:underline">Manage access in your Google Account</a>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-5 w-5 shrink-0 text-slate-500">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
      <path d="M9 15l2 2 4-4" />
    </svg>
  );
}
