import "server-only";
import { prisma } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { formatLocal, safeTimeZone, zonedTimeToUtc } from "@/lib/assistant/time";
import { runAfterResponse } from "@/lib/analytics";
import { CALENDAR_EVENTS_SCOPE, GoogleApiError, googleAccessToken, googleCalendarAccess, googleRequest } from "@/lib/googleCalendar";

/**
 * Two-way sync between a user's Mate-E calendar and their Google primary calendar.
 *
 * Push first: Mate-E events not yet in Google are created there (externalSource "mate-e"),
 * and linked events changed or deleted in Mate-E since they last matched Google
 * (updatedAt > externalSyncedAt) are patched or deleted there. Then pull: Google events in a
 * window around today are created or updated in Mate-E (externalSource "google"), and linked
 * events cancelled or gone in Google are removed. Every sync write sets updatedAt and
 * externalSyncedAt to the same moment, so the sync's own writes never look like edits.
 *
 * Tokens come from Clerk per sync and are never stored.
 */

const PULL_PAST_DAYS = 7;
const PULL_FUTURE_DAYS = 120;
const MAX_PULL_PAGES = 8;
const MAX_PUSHES = 100;
const LOCK_MS = 90_000;
const CRON_INTERVAL_MS = 8 * 60_000;

export type SyncResult = {
  ok: boolean;
  status: "active" | "needs_auth" | "error" | "not_connected" | "busy";
  pushed: number;
  pulled: number;
  removed: number;
  error?: string;
};

type GoogleTime = { date?: string; dateTime?: string; timeZone?: string };
type GoogleEvent = {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  start?: GoogleTime;
  end?: GoogleTime;
  etag?: string;
  htmlLink?: string;
  recurringEventId?: string;
  extendedProperties?: { private?: Record<string, string> };
};

type LocalEvent = {
  id: string;
  title: string;
  description: string | null;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  recurrence: string;
  recurrenceUntil: Date | null;
  reminderMinutes: number | null;
  allDay: boolean;
  externalId: string | null;
  externalSource: string | null;
  etag: string | null;
  externalSyncedAt: Date | null;
  updatedAt: Date;
  deletedAt: Date | null;
};

const localSelect = {
  id: true, title: true, description: true, startsAt: true, endsAt: true, timezone: true, recurrence: true,
  recurrenceUntil: true, reminderMinutes: true, allDay: true, externalId: true, externalSource: true, etag: true,
  externalSyncedAt: true, updatedAt: true, deletedAt: true,
} as const;

const LINKED = ["google", "mate-e"];

function dateKey(date: Date, timeZone: string) {
  return formatLocal(date, timeZone).slice(0, 10);
}

function fromDateKey(key: string, timeZone: string) {
  const [year, month, day] = key.split("-").map(Number);
  return zonedTimeToUtc(year, month, day, 0, 0, timeZone);
}

/** Mate-E event -> Google event body. */
export function toGoogleEvent(event: LocalEvent, options: { insert: boolean }) {
  const timeZone = safeTimeZone(event.timezone);
  const body: Record<string, unknown> = {
    summary: event.title,
    description: event.description ?? "",
    start: event.allDay ? { date: dateKey(event.startsAt, timeZone) } : { dateTime: event.startsAt.toISOString(), timeZone },
    end: event.allDay ? { date: dateKey(event.endsAt, timeZone) } : { dateTime: event.endsAt.toISOString(), timeZone },
  };
  // Only Mate-E's own events carry Mate-E's repeat rule and reminder; events that came from
  // Google keep the ones set there.
  if (event.externalSource !== "google") {
    body.recurrence = event.recurrence === "NONE"
      ? []
      : [`RRULE:FREQ=${event.recurrence}${event.recurrenceUntil ? `;UNTIL=${event.recurrenceUntil.toISOString().slice(0, 10).replace(/-/g, "")}T235959Z` : ""}`];
    body.reminders = event.reminderMinutes
      ? { useDefault: false, overrides: [{ method: "popup", minutes: Math.min(event.reminderMinutes, 40_320) }] }
      : { useDefault: false, overrides: [] };
  }
  if (options.insert) body.extendedProperties = { private: { mateEventId: event.id } };
  return body;
}

/** Google event -> the fields Mate-E stores. */
export function fromGoogleEvent(event: GoogleEvent, calendarTimeZone: string) {
  const timeZone = safeTimeZone(event.start?.timeZone || calendarTimeZone);
  const allDay = Boolean(event.start?.date && !event.start?.dateTime);
  const startsAt = allDay ? fromDateKey(event.start!.date!, timeZone) : new Date(event.start?.dateTime ?? "");
  let endsAt = allDay ? fromDateKey(event.end?.date ?? event.start!.date!, timeZone) : new Date(event.end?.dateTime ?? event.start?.dateTime ?? "");
  if (!(endsAt > startsAt)) endsAt = new Date(startsAt.getTime() + (allDay ? 86_400_000 : 30 * 60_000));
  return {
    title: (event.summary?.trim() || "(No title)").slice(0, 200),
    description: event.description ? event.description.slice(0, 4000) : null,
    startsAt,
    endsAt,
    timezone: timeZone,
    allDay,
    etag: event.etag ?? null,
    externalUrl: event.htmlLink ?? null,
  };
}

async function claim(userId: string, now: Date) {
  const result = await prisma.googleCalendarSync.updateMany({
    where: { userId, OR: [{ syncingUntil: null }, { syncingUntil: { lt: now } }] },
    data: { syncingUntil: new Date(now.getTime() + LOCK_MS) },
  });
  return result.count > 0;
}

async function finish(userId: string, data: { status: string; lastError: string | null; synced: boolean }) {
  await prisma.googleCalendarSync.updateMany({
    where: { userId },
    data: { status: data.status, lastError: data.lastError, syncingUntil: null, ...(data.synced ? { lastSyncedAt: new Date() } : {}) },
  });
}

const isGone = (error: unknown) => error instanceof GoogleApiError && (error.status === 404 || error.status === 410);

/** Write local changes to Google. Returns the number of Google writes. */
async function push(token: string, userId: string, calendarId: string, since: Date | null, now: Date) {
  const base = `/calendars/${encodeURIComponent(calendarId)}/events`;
  let writes = 0;
  const markSynced = (id: string, data: Record<string, unknown> = {}) => {
    const at = new Date();
    return prisma.calendarEvent.update({ where: { id }, data: { ...data, externalSyncedAt: at, updatedAt: at } });
  };
  const insert = async (event: LocalEvent) => {
    // A copy made earlier whose link wasn't saved (the write failed after Google's): reuse it.
    const earlier = await googleRequest<{ items?: GoogleEvent[] }>(token, "GET", base, {
      params: { privateExtendedProperty: `mateEventId=${event.id}`, maxResults: "1", showDeleted: "false" },
    });
    const found = earlier.items?.find((item) => item.status !== "cancelled" && !item.recurringEventId);
    if (found) {
      const updated = await googleRequest<GoogleEvent>(token, "PATCH", `${base}/${encodeURIComponent(found.id)}`, { body: toGoogleEvent(event, { insert: false }) });
      await markSynced(event.id, { externalId: updated.id, externalSource: "mate-e", etag: updated.etag ?? null, externalUrl: updated.htmlLink ?? null });
      writes++;
      return;
    }
    const created = await googleRequest<GoogleEvent>(token, "POST", base, { body: toGoogleEvent(event, { insert: true }) });
    await markSynced(event.id, { externalId: created.id, externalSource: event.externalSource === "google" ? "mate-e" : event.externalSource ?? "mate-e", etag: created.etag ?? null, externalUrl: created.htmlLink ?? null });
    writes++;
  };

  // 1. Mate-E events Google hasn't seen: anything current or upcoming (or still repeating).
  const fresh = await prisma.calendarEvent.findMany({
    where: {
      userId,
      deletedAt: null,
      externalSource: null,
      OR: [{ endsAt: { gte: new Date(now.getTime() - 86_400_000) } }, { recurrence: { not: "NONE" }, OR: [{ recurrenceUntil: null }, { recurrenceUntil: { gte: now } }] }],
    },
    select: localSelect,
    orderBy: { startsAt: "asc" },
    take: MAX_PUSHES,
  });
  for (const event of fresh) await insert(event);

  // 2. Linked events edited or deleted in Mate-E since they last matched Google.
  const recent = await prisma.calendarEvent.findMany({
    where: { userId, externalSource: { in: LINKED }, externalId: { not: null }, ...(since ? { updatedAt: { gte: new Date(since.getTime() - 5 * 60_000) } } : {}) },
    select: localSelect,
    take: 500,
  });
  const dirty = recent.filter((event) => !event.externalSyncedAt || event.updatedAt.getTime() > event.externalSyncedAt.getTime());
  for (const event of dirty.slice(0, MAX_PUSHES)) {
    const path = `${base}/${encodeURIComponent(event.externalId!)}`;
    if (event.deletedAt) {
      try {
        await googleRequest(token, "DELETE", path);
        writes++;
      } catch (error) {
        if (!isGone(error) && !(error instanceof GoogleApiError && error.status === 403)) throw error;
      }
      await markSynced(event.id);
      continue;
    }
    try {
      const updated = await googleRequest<GoogleEvent>(token, "PATCH", path, { body: toGoogleEvent(event, { insert: false }) });
      await markSynced(event.id, { etag: updated.etag ?? null, externalUrl: updated.htmlLink ?? null });
      writes++;
    } catch (error) {
      if (isGone(error)) {
        // Deleted in Google but changed (or restored) in Mate-E: Mate-E's edit wins.
        await insert(event);
      } else if (error instanceof GoogleApiError && error.status === 403) {
        // Not ours to change (e.g. someone else's invite): Google's version comes back on pull.
        await prisma.calendarEvent.update({ where: { id: event.id }, data: { etag: null, externalSyncedAt: event.updatedAt, updatedAt: event.updatedAt } });
      } else {
        throw error;
      }
    }
  }
  return writes;
}

/** Bring Google's events into Mate-E. Returns counts of created/updated and removed rows. */
async function pull(token: string, userId: string, calendarId: string, projectId: string, now: Date) {
  const timeMin = new Date(now.getTime() - PULL_PAST_DAYS * 86_400_000);
  const timeMax = new Date(now.getTime() + PULL_FUTURE_DAYS * 86_400_000);
  const items: GoogleEvent[] = [];
  let calendarTimeZone = "UTC";
  let pageToken: string | undefined;
  let complete = false;
  for (let page = 0; page < MAX_PULL_PAGES; page++) {
    const result = await googleRequest<{ items?: GoogleEvent[]; nextPageToken?: string; timeZone?: string }>(
      token, "GET", `/calendars/${encodeURIComponent(calendarId)}/events`,
      {
        params: {
          timeMin: timeMin.toISOString(),
          timeMax: timeMax.toISOString(),
          singleEvents: "true",
          showDeleted: "true",
          maxResults: "250",
          ...(pageToken ? { pageToken } : {}),
        },
      }
    );
    if (result.timeZone) calendarTimeZone = result.timeZone;
    items.push(...(result.items ?? []));
    pageToken = result.nextPageToken;
    if (!pageToken) {
      complete = true;
      break;
    }
  }

  const ids = items.map((item) => item.id);
  const local = await prisma.calendarEvent.findMany({
    where: {
      userId,
      externalSource: { in: LINKED },
      OR: [{ externalId: { in: ids.length ? ids : ["-"] } }, { startsAt: { gte: timeMin, lt: timeMax } }, { recurrence: { not: "NONE" } }],
    },
    select: { ...localSelect, externalUrl: true },
  });
  const byExternalId = new Map(local.filter((event) => event.externalId).map((event) => [event.externalId!, event]));
  // Mate-E's own repeating events live in Google as one series; their instances come back
  // individually and must not be imported as separate events.
  const ownSeries = new Set(local.filter((event) => event.externalSource === "mate-e" && event.recurrence !== "NONE").map((event) => event.externalId));
  const seen = new Set<string>();
  let pulled = 0;
  let removed = 0;
  const at = () => new Date();

  for (const item of items) {
    seen.add(item.id);
    if (item.recurringEventId) seen.add(item.recurringEventId);
    if (item.recurringEventId && ownSeries.has(item.recurringEventId)) continue;
    let existing = byExternalId.get(item.id);
    // Pushed from Mate-E, but the link wasn't saved: reconnect it instead of importing a copy.
    const mateId = item.extendedProperties?.private?.mateEventId;
    if (!existing && mateId && item.status !== "cancelled") {
      // Only when the Mate-E event has no link at all: an event re-created in Google (after an
      // undo, say) leaves its old copy behind, which must not steal the link back.
      const own = await prisma.calendarEvent.findFirst({ where: { id: mateId, userId, externalId: null }, select: { ...localSelect, externalUrl: true } });
      if (own) {
        const time = at();
        await prisma.calendarEvent.update({ where: { id: own.id }, data: { externalId: item.id, externalSource: "mate-e", etag: item.etag ?? null, externalSyncedAt: time, updatedAt: time } });
        existing = { ...own, externalId: item.id, externalSource: "mate-e" };
      }
    }

    if (item.status === "cancelled") {
      if (existing && !existing.deletedAt) {
        const time = at();
        await prisma.calendarEvent.update({ where: { id: existing.id }, data: { deletedAt: time, externalSyncedAt: time, updatedAt: time } });
        removed++;
      }
      continue;
    }
    if (!item.start?.dateTime && !item.start?.date) continue;
    const fields = fromGoogleEvent(item, calendarTimeZone);
    if (Number.isNaN(fields.startsAt.getTime())) continue;

    if (existing) {
      const dirty = !existing.externalSyncedAt || existing.updatedAt.getTime() > existing.externalSyncedAt.getTime();
      if (dirty || (existing.etag && existing.etag === item.etag && !existing.deletedAt)) continue;
      const time = at();
      // Mate-E's own events keep Mate-E's repeat rule and reminder; the rest follows Google.
      const data = existing.externalSource === "mate-e"
        ? { title: fields.title, description: fields.description, startsAt: existing.recurrence === "NONE" ? fields.startsAt : existing.startsAt, endsAt: existing.recurrence === "NONE" ? fields.endsAt : existing.endsAt, etag: fields.etag, externalUrl: fields.externalUrl }
        : fields;
      await prisma.calendarEvent.update({ where: { id: existing.id }, data: { ...data, deletedAt: null, reminderSentAt: null, externalSyncedAt: time, updatedAt: time } });
      pulled++;
      continue;
    }

    const time = at();
    await prisma.calendarEvent.create({
      data: { ...fields, userId, projectId, externalId: item.id, externalSource: "google", reminderMinutes: null, externalSyncedAt: time, updatedAt: time },
    }).catch((error: unknown) => {
      // Created by a sync running at the same moment: nothing to do.
      if ((error as { code?: string })?.code !== "P2002") throw error;
    });
    pulled++;
  }

  // Linked one-off events in the window that Google no longer has were deleted there.
  if (complete) {
    for (const event of local) {
      if (event.deletedAt || !event.externalId || seen.has(event.externalId)) continue;
      if (event.recurrence !== "NONE") continue;
      if (event.startsAt < timeMin || event.startsAt >= timeMax) continue;
      const dirty = !event.externalSyncedAt || event.updatedAt.getTime() > event.externalSyncedAt.getTime();
      if (dirty) continue;
      const time = at();
      await prisma.calendarEvent.update({ where: { id: event.id }, data: { deletedAt: time, externalSyncedAt: time, updatedAt: time } });
      removed++;
    }
  }
  return { pulled, removed };
}

/** Run one two-way sync for a user. Safe to call often: concurrent calls skip. */
export async function syncGoogleCalendar(userId: string, now = new Date()): Promise<SyncResult> {
  const empty = { pushed: 0, pulled: 0, removed: 0 };
  const connection = await prisma.googleCalendarSync.findUnique({ where: { userId } });
  if (!connection) return { ok: false, status: "not_connected", ...empty };
  if (!(await claim(userId, now))) return { ok: true, status: "busy", ...empty };

  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { clerkUserId: true } });
    if (!user) throw new Error("User not found.");
    const auth = await googleAccessToken(user.clerkUserId, CALENDAR_EVENTS_SCOPE);
    if (auth.status !== "ok") {
      const message = auth.status === "not_connected" ? "Google isn't linked to this account anymore." : "Google needs you to allow calendar access again.";
      await finish(userId, { status: "needs_auth", lastError: message, synced: false });
      return { ok: false, status: "needs_auth", ...empty, error: message };
    }

    let projectId = connection.projectId;
    if (projectId && !(await prisma.workspaceProject.findFirst({ where: { id: projectId, userId, deletedAt: null }, select: { id: true } }))) projectId = null;
    if (!projectId) {
      projectId = (await getActiveWorkspaceProject(userId)).id;
      await prisma.googleCalendarSync.update({ where: { userId }, data: { projectId } });
    }

    const pushed = connection.pushEnabled ? await push(auth.token, userId, connection.calendarId, connection.lastSyncedAt, now) : 0;
    const { pulled, removed } = connection.pullEnabled ? await pull(auth.token, userId, connection.calendarId, projectId, now) : { pulled: 0, removed: 0 };
    await finish(userId, { status: "active", lastError: null, synced: true });
    return { ok: true, status: "active", pushed, pulled, removed };
  } catch (error) {
    const needsAuth = error instanceof GoogleApiError && (error.status === 401 || (error.status === 403 && /insufficient|scope/i.test(`${error.reason} ${error.message}`)));
    const disabled = error instanceof GoogleApiError && /accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(`${error.reason} ${error.message}`);
    const message = needsAuth
      ? "Google needs you to allow calendar access again."
      : disabled
        ? "The Google Calendar API isn't enabled for Mate-E's Google Cloud project yet."
        : "Couldn't sync with Google Calendar. Mate-E will try again shortly.";
    if (!needsAuth && !disabled) console.error("[GoogleCalendarSync] sync failed:", error);
    await finish(userId, { status: needsAuth ? "needs_auth" : "error", lastError: message, synced: false }).catch(() => undefined);
    return { ok: false, status: needsAuth ? "needs_auth" : "error", ...empty, error: message };
  }
}

/**
 * After a Mate-E calendar change, copy it to Google once the response is sent. Costs one
 * lookup for users without Google Calendar connected.
 */
export function syncGoogleSoon(userId: string) {
  runAfterResponse(async () => {
    if (!(await mayStillSync(userId))) return;
    await syncGoogleCalendar(userId).catch(() => undefined);
  });
}

/**
 * Background syncs stop when the account no longer has access (the plan changed, or it
 * left the allowlist). The connection stays, so syncing resumes if access returns.
 */
async function mayStillSync(userId: string) {
  const connected = await prisma.googleCalendarSync.findUnique({ where: { userId }, select: { user: { select: { clerkUserId: true } } } });
  if (!connected) return false;
  return (await googleCalendarAccess(connected.user.clerkUserId)) === "allowed";
}

/** After the user grants access: start (or resume) syncing and run the first sync. */
export async function connectGoogleCalendar(userId: string, clerkUserId: string) {
  const auth = await googleAccessToken(clerkUserId, CALENDAR_EVENTS_SCOPE);
  if (auth.status !== "ok") return { ok: false as const, status: auth.status };
  const project = await getActiveWorkspaceProject(userId);
  await prisma.googleCalendarSync.upsert({
    where: { userId },
    create: { userId, projectId: project.id },
    update: { status: "active", lastError: null },
  });
  const result = await syncGoogleCalendar(userId);
  return { ok: true as const, status: "active" as const, account: auth.account, result };
}

/**
 * Stop syncing. Copies of Google events stored in Mate-E are deleted (as the privacy policy
 * promises); Mate-E's own events stay in Mate-E, and the copies already in Google stay there.
 */
export async function disconnectGoogleCalendar(userId: string) {
  const [deleted] = await prisma.$transaction([
    prisma.calendarEvent.deleteMany({ where: { userId, externalSource: "google" } }),
    prisma.calendarEvent.updateMany({ where: { userId, externalSource: "mate-e" }, data: { externalSource: null, externalId: null, etag: null, externalSyncedAt: null, externalUrl: null } }),
    prisma.googleCalendarSync.deleteMany({ where: { userId } }),
  ]);
  return { removedEvents: deleted.count };
}

/** Cron: sync every active connection that hasn't synced recently. */
export async function syncDueConnections(now = new Date(), budgetMs = 50_000) {
  const due = await prisma.googleCalendarSync.findMany({
    where: { status: { in: ["active", "error"] }, OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lt: new Date(now.getTime() - CRON_INTERVAL_MS) } }] },
    orderBy: { lastSyncedAt: { sort: "asc", nulls: "first" } },
    select: { userId: true },
    take: 50,
  });
  const started = Date.now();
  const results: Array<{ userId: string; status: string }> = [];
  for (const { userId } of due) {
    if (Date.now() - started > budgetMs) break;
    if (!(await mayStillSync(userId))) {
      // Leave the queue until the user syncs again with access (opening the calendar does).
      await prisma.googleCalendarSync.updateMany({ where: { userId }, data: { status: "paused" } });
      results.push({ userId, status: "paused" });
      continue;
    }
    const result = await syncGoogleCalendar(userId);
    results.push({ userId, status: result.status });
  }
  return results;
}

/** Status for the calendar's Google panel. */
export async function googleCalendarStatus(userId: string) {
  const connection = await prisma.googleCalendarSync.findUnique({
    where: { userId },
    select: { status: true, lastError: true, lastSyncedAt: true, pushEnabled: true, pullEnabled: true },
  });
  return connection;
}
