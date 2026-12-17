import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";
import { can } from "@/lib/entitlements";

/**
 * Read-only Google Calendar access through the user's Google account in Clerk.
 *
 * Clerk holds the OAuth tokens. The browser asks for the scope (createExternalAccount or
 * reauthorize with additionalScopes); the server fetches a fresh access token from Clerk
 * for each request and calls the Calendar API. Tokens never leave the server, nothing is
 * written to Google, and nothing read from Google is stored.
 */

import { CALENDAR_EVENTS_SCOPE, CALENDAR_READONLY_SCOPE, CALENDAR_SCOPES } from "@/lib/googleScopes";

export { CALENDAR_EVENTS_SCOPE, CALENDAR_READONLY_SCOPE, CALENDAR_SCOPES };
const CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const MAX_CALENDARS = 10;
const EVENTS_PER_CALENDAR = 25;
const MAX_EVENTS = 50;
const WINDOW_DAYS = 14;

export type CalendarSummary = { id: string; name: string; primary: boolean; color: string | null; accessRole: string; timeZone: string | null };
export type CalendarEventSummary = {
  id: string;
  calendarId: string;
  calendarName: string;
  title: string;
  /** ISO date-time, or YYYY-MM-DD for all-day events. */
  start: string;
  end: string;
  allDay: boolean;
};

export type CalendarOverview =
  | { status: "ok"; account: string | null; calendars: CalendarSummary[]; events: CalendarEventSummary[]; windowDays: number; fetchedAt: string }
  /** No Google account linked to this Mate-E user. */
  | { status: "not_connected" }
  /** Google is linked but calendar access wasn't granted (or was denied). */
  | { status: "missing_scope"; account: string | null }
  /** Access was revoked, expired and couldn't be refreshed, or Google rejected the token. */
  | { status: "expired"; account: string | null }
  | { status: "error"; message: string };

/**
 * Who may open the calendar demo: verified email addresses listed in
 * CALENDAR_TEST_ALLOWED_EMAILS, or Clerk user ids in CALENDAR_TEST_ALLOWED_USER_IDS
 * (comma-separated). With neither set, no one can.
 */
export async function canUseCalendarTest(clerkUserId: string | null | undefined) {
  return isAllowlisted(clerkUserId);
}

/**
 * Who can connect Google Calendar in the app. Until Google verifies the app only test users
 * can grant access, so it follows the same allowlist; set GOOGLE_CALENDAR_SYNC_FOR_EVERYONE=true
 * to open it to all users.
 */
export type GoogleCalendarAccess = "allowed" | "upgrade" | "unavailable";

/**
 * Who may sync with Google Calendar. While Google verification is pending, only the
 * allowlist. Once GOOGLE_CALENDAR_SYNC_FOR_EVERYONE is on, plans that include calendar
 * sync (build guide: Premium); others are offered the upgrade. The allowlist always has
 * access, for testing.
 */
export async function googleCalendarAccess(clerkUserId: string | null | undefined): Promise<GoogleCalendarAccess> {
  if (!clerkUserId) return "unavailable";
  if (process.env.GOOGLE_CALENDAR_SYNC_FOR_EVERYONE === "true") {
    const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } }).catch(() => null);
    if (user && (await can(user.id, "calendarSync"))) return "allowed";
    return (await isAllowlisted(clerkUserId)) ? "allowed" : "upgrade";
  }
  return (await isAllowlisted(clerkUserId)) ? "allowed" : "unavailable";
}

export async function canUseGoogleCalendar(clerkUserId: string | null | undefined) {
  return (await googleCalendarAccess(clerkUserId)) === "allowed";
}

/** Google test users (the allowlist above); they can use Google features before Google's review. */
export async function isGoogleTestUser(clerkUserId: string | null | undefined) {
  return isAllowlisted(clerkUserId);
}

async function isAllowlisted(clerkUserId: string | null | undefined) {
  if (!clerkUserId) return false;
  const list = (value: string | undefined) => (value ?? "").split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
  const allowedIds = list(process.env.CALENDAR_TEST_ALLOWED_USER_IDS);
  if (allowedIds.includes(clerkUserId.toLowerCase())) return true;
  const allowedEmails = list(process.env.CALENDAR_TEST_ALLOWED_EMAILS);
  if (!allowedEmails.length) return false;
  try {
    const user = await (await clerkClient()).users.getUser(clerkUserId);
    return user.emailAddresses.some(
      (address) => address.verification?.status === "verified" && allowedEmails.includes(address.emailAddress.toLowerCase())
    );
  } catch {
    return false;
  }
}

export type TokenResult =
  | { status: "ok"; token: string; account: string | null }
  | { status: "not_connected" | "missing_scope" | "expired"; account: string | null };

/** A fresh Google access token from Clerk, if the user granted `requiredScope`. */
export async function googleAccessToken(clerkUserId: string, requiredScope: string): Promise<TokenResult> {
  const clerk = await clerkClient();
  const user = await clerk.users.getUser(clerkUserId);
  const google = user.externalAccounts.find((account) => account.provider === "oauth_google" || account.provider === "google");
  if (!google) return { status: "not_connected", account: null };
  const account = google.emailAddress || null;
  if (google.verification?.status && google.verification.status !== "verified") return { status: "missing_scope", account };
  let tokens;
  try {
    tokens = await clerk.users.getUserOauthAccessToken(clerkUserId, "google");
  } catch {
    // Clerk couldn't refresh the token (revoked, or the refresh token expired).
    return { status: "expired", account };
  }
  const token = tokens.data[0];
  if (!token?.token) return { status: "expired", account };
  // Scopes may be missing from the response on some Clerk versions; then let Google decide.
  if (token.scopes?.length && !token.scopes.includes(requiredScope)) return { status: "missing_scope", account };
  return { status: "ok", token: token.token, account };
}

/**
 * Revoke the user's Google grant (all scopes Mate-E was given), for account deletion.
 * Best effort: returns false when there is nothing to revoke or Google refuses.
 */
export async function revokeGoogleAccess(clerkUserId: string) {
  try {
    const clerk = await clerkClient();
    const tokens = await clerk.users.getUserOauthAccessToken(clerkUserId, "google");
    const token = tokens.data[0]?.token;
    if (!token) return false;
    const response = await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export class GoogleApiError extends Error {
  constructor(readonly status: number, readonly reason: string, message: string) {
    super(message);
  }
}

async function googleGet<T>(token: string, path: string, params: Record<string, string> = {}): Promise<T> {
  return googleRequest<T>(token, "GET", path, { params });
}

/** One Calendar API call. Throws GoogleApiError with Google's status and reason. */
export async function googleRequest<T>(
  token: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  options: { params?: Record<string, string>; body?: unknown } = {}
): Promise<T> {
  const url = new URL(`${CALENDAR_API}${path}`);
  for (const [key, value] of Object.entries(options.params ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(options.body ? { "Content-Type": "application/json" } : {}) },
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { message?: string; errors?: Array<{ reason?: string }>; details?: Array<{ reason?: string }> } } | null;
    const reason = body?.error?.errors?.[0]?.reason || body?.error?.details?.[0]?.reason || "";
    throw new GoogleApiError(response.status, reason, body?.error?.message || `Google Calendar returned ${response.status}.`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json().catch(() => undefined)) as T;
}

type GoogleCalendarListEntry = { id: string; summary?: string; summaryOverride?: string; primary?: boolean; backgroundColor?: string; accessRole?: string; timeZone?: string; selected?: boolean; hidden?: boolean };
type GoogleEvent = { id: string; status?: string; summary?: string; start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string } };

/** The user's calendars and their events for the next two weeks, read-only. */
export async function getCalendarOverview(clerkUserId: string, now = new Date()): Promise<CalendarOverview> {
  let auth: TokenResult;
  try {
    auth = await googleAccessToken(clerkUserId, CALENDAR_READONLY_SCOPE);
  } catch (error) {
    console.error("[GoogleCalendar] token lookup failed:", error);
    return { status: "error", message: "Couldn't reach the sign-in service. Try again in a moment." };
  }
  if (auth.status !== "ok") return auth.status === "not_connected" ? { status: "not_connected" } : { status: auth.status, account: auth.account };
  return readCalendars(auth.token, auth.account, now);
}

/** Calendars and upcoming events with an access token already in hand. */
export async function readCalendars(token: string, account: string | null, now = new Date()): Promise<CalendarOverview> {
  const auth = { token, account };
  try {
    const list = await googleGet<{ items?: GoogleCalendarListEntry[] }>(auth.token, "/users/me/calendarList", { maxResults: "50", minAccessRole: "reader" });
    const calendars: CalendarSummary[] = (list.items ?? [])
      .filter((item) => !item.hidden)
      .sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary)))
      .map((item) => ({
        id: item.id,
        name: item.summaryOverride || item.summary || item.id,
        primary: Boolean(item.primary),
        color: item.backgroundColor ?? null,
        accessRole: item.accessRole ?? "reader",
        timeZone: item.timeZone ?? null,
      }));

    const timeMin = now.toISOString();
    const timeMax = new Date(now.getTime() + WINDOW_DAYS * 86_400_000).toISOString();
    const shown = (list.items ?? []).filter((item) => !item.hidden && item.selected !== false).slice(0, MAX_CALENDARS);
    const perCalendar = await Promise.all(
      shown.map(async (calendar) => {
        try {
          const result = await googleGet<{ items?: GoogleEvent[] }>(auth.token, `/calendars/${encodeURIComponent(calendar.id)}/events`, {
            timeMin,
            timeMax,
            singleEvents: "true",
            orderBy: "startTime",
            maxResults: String(EVENTS_PER_CALENDAR),
          });
          const name = calendar.summaryOverride || calendar.summary || calendar.id;
          return (result.items ?? [])
            .filter((event) => event.status !== "cancelled" && (event.start?.dateTime || event.start?.date))
            .map((event): CalendarEventSummary => ({
              id: event.id,
              calendarId: calendar.id,
              calendarName: name,
              title: event.summary?.trim() || "(No title)",
              start: event.start?.dateTime || event.start?.date || "",
              end: event.end?.dateTime || event.end?.date || "",
              allDay: !event.start?.dateTime,
            }));
        } catch (error) {
          // One unreadable calendar shouldn't hide the rest; token problems still surface.
          if (error instanceof GoogleApiError && (error.status === 401 || error.status === 403)) throw error;
          return [];
        }
      })
    );
    const sortKey = (event: CalendarEventSummary) => (event.allDay ? `${event.start}T00:00:00` : new Date(event.start).toISOString());
    const events = perCalendar.flat().sort((a, b) => sortKey(a).localeCompare(sortKey(b))).slice(0, MAX_EVENTS);
    return { status: "ok", account: auth.account, calendars, events, windowDays: WINDOW_DAYS, fetchedAt: now.toISOString() };
  } catch (error) {
    if (error instanceof GoogleApiError) {
      if (error.status === 401) return { status: "expired", account: auth.account };
      if (error.status === 403 && /insufficient|scope|permission/i.test(`${error.reason} ${error.message}`) && !/accessNotConfigured|SERVICE_DISABLED/i.test(error.reason)) {
        return { status: "missing_scope", account: auth.account };
      }
      if (error.status === 403 && /accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(`${error.reason} ${error.message}`)) {
        return { status: "error", message: "The Google Calendar API isn't enabled for Mate-E's Google Cloud project yet." };
      }
      if (error.status === 429) return { status: "error", message: "Google is rate-limiting requests. Try again in a minute." };
    }
    console.error("[GoogleCalendar] fetch failed:", error);
    return { status: "error", message: "Couldn't load your Google Calendar right now. Try again." };
  }
}
