"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useUser } from "@clerk/nextjs";
import type { CalendarEventSummary, CalendarOverview, CalendarSummary } from "@/lib/googleCalendar";

/**
 * Google Calendar connection demo: connect (or reauthorize) Google with read-only calendar
 * access through Clerk, then list calendars and the next two weeks of events. The browser
 * only starts the OAuth consent; tokens stay with Clerk and the server.
 */

type Phase = "loading" | "redirecting" | "ready";

function errorText(error: unknown) {
  const clerkError = error as { errors?: Array<{ longMessage?: string; message?: string }> };
  return clerkError?.errors?.[0]?.longMessage || clerkError?.errors?.[0]?.message || (error instanceof Error ? error.message : "Something went wrong.");
}

function dayKey(event: CalendarEventSummary) {
  if (event.allDay) return event.start.slice(0, 10);
  const date = new Date(event.start);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDay(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(year, month - 1, day));
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function formatTimes(event: CalendarEventSummary) {
  if (event.allDay) {
    // Google's all-day end date is exclusive.
    const [y, m, d] = event.end.slice(0, 10).split("-").map(Number);
    const last = new Date(y, m - 1, d - 1);
    const startKey = event.start.slice(0, 10);
    const lastKey = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, "0")}-${String(last.getDate()).padStart(2, "0")}`;
    return { start: "All day", end: lastKey > startKey ? `until ${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(last)}` : "" };
  }
  const start = new Date(event.start);
  const end = new Date(event.end);
  const sameDay = start.toDateString() === end.toDateString();
  return {
    start: timeFormat.format(start),
    end: sameDay ? timeFormat.format(end) : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(end),
  };
}

export default function CalendarTestClient({ scope }: { scope: string }) {
  const { isLoaded, user } = useUser();
  const [phase, setPhase] = useState<Phase>("loading");
  const [overview, setOverview] = useState<CalendarOverview | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [returned, setReturned] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch("/api/calendar-test", { cache: "no-store" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; overview?: CalendarOverview; error?: string } | null;
      if (!response.ok || !data?.ok || !data.overview) throw new Error(data?.error || "Couldn't load your calendar.");
      setOverview(data.overview);
    } catch (error) {
      setOverview({ status: "error", message: error instanceof Error ? error.message : "Couldn't load your calendar." });
    } finally {
      setRefreshing(false);
      setPhase("ready");
    }
  }, []);

  useEffect(() => {
    // Back from Google's consent screen: note it, then tidy the address.
    const url = new URL(window.location.href);
    if (url.searchParams.has("connected")) {
      setReturned(true);
      url.searchParams.delete("connected");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
    void load();
  }, [load]);

  /** Start Google's consent screen: link Google if needed, otherwise reauthorize with the calendar scope. */
  async function connect() {
    if (!user) return;
    setActionError(null);
    setPhase("redirecting");
    try {
      const redirectUrl = `${window.location.origin}/calendar-test?connected=1`;
      const existing = user.externalAccounts.find((account) => account.provider === "google");
      const account = existing
        ? await existing.reauthorize({ redirectUrl, additionalScopes: [scope], oidcPrompt: "consent" })
        : await user.createExternalAccount({ strategy: "oauth_google", redirectUrl, additionalScopes: [scope], oidcPrompt: "consent" });
      const target = account.verification?.externalVerificationRedirectURL;
      if (!target) throw new Error("Google didn't return a consent page. Try again.");
      window.location.assign(target.href);
    } catch (error) {
      setActionError(errorText(error));
      setPhase("ready");
    }
  }

  const googleAccount = user?.externalAccounts.find((account) => account.provider === "google") ?? null;
  const status = overview?.status;
  const account = overview && "account" in overview ? overview.account : googleAccount?.emailAddress ?? null;

  const days = useMemo(() => {
    if (overview?.status !== "ok") return [];
    const groups = new Map<string, CalendarEventSummary[]>();
    for (const event of overview.events) {
      const key = dayKey(event);
      groups.set(key, [...(groups.get(key) ?? []), event]);
    }
    return [...groups.entries()];
  }, [overview]);
  const colorById = useMemo(() => {
    const map = new Map<string, string | null>();
    if (overview?.status === "ok") for (const calendar of overview.calendars) map.set(calendar.id, calendar.color);
    return map;
  }, [overview]);

  const busy = phase !== "ready" || !isLoaded;
  const connectLabel = phase === "redirecting" ? "Opening Google…" : status === "not_connected" ? "Connect Google Calendar" : status === "ok" ? "Reconnect Google Calendar" : "Grant calendar access";

  return (
    <main className="min-h-[calc(100vh-64px)] bg-[radial-gradient(circle_at_top,rgba(45,212,191,0.12),transparent_42%),linear-gradient(180deg,#f7fffd_0%,#ffffff_100%)] px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto grid w-full max-w-4xl gap-5">
        <section className="rounded-[2rem] border border-teal-100 bg-white/90 p-6 shadow-sm sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Integration</p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">Google Calendar connection</h1>
            <StatusBadge phase={phase} status={status} />
          </div>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Mate-E asks Google for <strong>read-only</strong> access to your calendars so it can show your events and plan around them.
            It never creates, changes or deletes Google Calendar events, and nothing shown here is stored.
          </p>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 px-3 py-2">
              <dt className="text-xs font-medium text-slate-500">Google account</dt>
              <dd className="mt-0.5 truncate text-slate-900">{account ?? (status === "not_connected" ? "Not connected" : "—")}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2">
              <dt className="text-xs font-medium text-slate-500">Permission requested</dt>
              <dd className="mt-0.5 truncate font-mono text-xs leading-5 text-slate-900" title={scope}>{scope.replace("https://www.googleapis.com/auth/", "")}</dd>
            </div>
          </dl>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {status !== "ok" ? (
              <button type="button" onClick={() => void connect()} disabled={busy || !user} className="rounded-full bg-teal-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-700 disabled:bg-slate-300 disabled:text-slate-600">
                {connectLabel}
              </button>
            ) : (
              <button type="button" onClick={() => void load()} disabled={refreshing} className="rounded-full bg-teal-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-700 disabled:bg-slate-300 disabled:text-slate-600">
                {refreshing ? "Refreshing…" : "Refresh events"}
              </button>
            )}
            {status === "ok" ? (
              <button type="button" onClick={() => void connect()} disabled={busy} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-60">
                {connectLabel}
              </button>
            ) : null}
            <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-slate-500 underline-offset-4 hover:text-slate-900 hover:underline">
              Manage access in your Google Account
            </a>
          </div>

          {actionError ? <Notice tone="error" title="Couldn't start Google's consent screen">{actionError}</Notice> : null}
          {phase === "ready" && status === "missing_scope" ? (
            <Notice tone="warn" title={returned ? "Calendar access wasn't granted" : "Calendar access needed"}>
              {returned
                ? "Google didn't give Mate-E permission to read your calendar. That's fine: nothing was shared. Choose “Grant calendar access” to try again."
                : "Your Google account is linked, but Mate-E doesn't have permission to read your calendar yet. Choose “Grant calendar access” to continue."}
            </Notice>
          ) : null}
          {phase === "ready" && status === "expired" ? (
            <Notice tone="warn" title="Calendar access expired or was removed">
              Google no longer accepts Mate-E&rsquo;s access, for example because it was revoked in your Google Account. Choose “Grant calendar access” to reconnect.
            </Notice>
          ) : null}
          {phase === "ready" && status === "not_connected" && returned ? (
            <Notice tone="warn" title="Google wasn't connected">The Google sign-in was cancelled. Choose “Connect Google Calendar” to try again.</Notice>
          ) : null}
          {phase === "ready" && overview?.status === "error" ? (
            <Notice tone="error" title="Couldn't load your calendar">
              {overview.message}{" "}
              <button type="button" onClick={() => void load()} className="font-medium underline underline-offset-2">Try again</button>
            </Notice>
          ) : null}
          {phase === "ready" && status === "ok" && returned ? (
            <Notice tone="ok" title="Google Calendar connected">Mate-E can now read your calendars. You can remove this access at any time in your Google Account.</Notice>
          ) : null}
        </section>

        {phase === "loading" ? (
          <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm" aria-busy="true">
            <p className="text-sm text-slate-500">Checking your Google connection…</p>
            <div className="mt-4 grid gap-2">
              {[0, 1, 2].map((item) => <div key={item} className="h-10 animate-pulse rounded-xl bg-slate-100" />)}
            </div>
          </section>
        ) : null}

        {overview?.status === "ok" ? (
          <>
            <CalendarList calendars={overview.calendars} />
            <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm sm:p-8" aria-busy={refreshing}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold text-slate-950">Upcoming events</h2>
                <p className="text-xs text-slate-500">
                  Next {overview.windowDays} days · updated {timeFormat.format(new Date(overview.fetchedAt))}
                </p>
              </div>
              {days.length ? (
                <div className="mt-4 grid gap-5">
                  {days.map(([key, events]) => (
                    <div key={key}>
                      <h3 className="text-sm font-semibold text-teal-900">{formatDay(key)}</h3>
                      <ul className="mt-2 divide-y divide-slate-100 rounded-2xl border border-slate-200">
                        {events.map((event) => {
                          const times = formatTimes(event);
                          return (
                            <li key={`${event.calendarId}:${event.id}`} className="flex items-start gap-3 px-3 py-2.5 sm:items-center">
                              <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full sm:mt-0" style={{ backgroundColor: colorById.get(event.calendarId) || "#0d9488" }} aria-hidden="true" />
                              <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3">
                                <p className="truncate text-sm font-medium text-slate-950 sm:flex-1">{event.title}</p>
                                <p className="text-xs text-slate-600 sm:w-48 sm:text-right">
                                  <span className="sr-only">Starts </span>{times.start}
                                  {times.end ? <><span aria-hidden="true"> – </span><span className="sr-only"> ends </span>{times.end}</> : null}
                                </p>
                                <p className="truncate text-xs text-slate-400 sm:w-40 sm:text-right">{event.calendarName}</p>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-4 rounded-2xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">No events in the next {overview.windowDays} days.</p>
              )}
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}

function CalendarList({ calendars }: { calendars: CalendarSummary[] }) {
  return (
    <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <h2 className="text-lg font-semibold text-slate-950">Your calendars <span className="font-normal text-slate-500">({calendars.length})</span></h2>
      {calendars.length ? (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {calendars.map((calendar) => (
            <li key={calendar.id} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: calendar.color || "#0d9488" }} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-slate-900">{calendar.name}</span>
              {calendar.primary ? <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800">Primary</span> : null}
              <span className="text-xs text-slate-400">{calendar.accessRole === "owner" ? "Owner" : calendar.accessRole === "writer" ? "Editor" : "View only"}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-slate-600">No calendars found on this Google account.</p>
      )}
    </section>
  );
}

function StatusBadge({ phase, status }: { phase: Phase; status: CalendarOverview["status"] | undefined }) {
  const [label, tone] =
    phase === "loading" ? ["Checking…", "bg-slate-100 text-slate-600"]
      : phase === "redirecting" ? ["Opening Google…", "bg-slate-100 text-slate-600"]
        : status === "ok" ? ["Connected", "bg-emerald-50 text-emerald-800"]
          : status === "not_connected" ? ["Not connected", "bg-slate-100 text-slate-700"]
            : status === "error" ? ["Error", "bg-rose-50 text-rose-800"]
              : ["Needs permission", "bg-amber-50 text-amber-900"];
  return <span className={`rounded-full px-3 py-1 text-xs font-semibold ${tone}`} role="status">{label}</span>;
}

function Notice({ tone, title, children }: { tone: "ok" | "warn" | "error"; title: string; children: React.ReactNode }) {
  const styles = tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-950" : tone === "warn" ? "border-amber-200 bg-amber-50 text-amber-950" : "border-rose-200 bg-rose-50 text-rose-950";
  return (
    <div className={`mt-4 rounded-2xl border px-4 py-3 text-sm leading-6 ${styles}`} role={tone === "error" ? "alert" : "status"}>
      <p className="font-semibold">{title}</p>
      <p className="mt-0.5">{children}</p>
    </div>
  );
}
