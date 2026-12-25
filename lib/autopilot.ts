import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { callLLMResult } from "@/lib/aiClient";
import { findFreeSlots, type ToolContext } from "@/lib/assistant/tools";
import { localDay, zonedTimeToUtc } from "@/lib/assistant/time";
import { formatSchedule, nextRunAt } from "@/lib/schedule";
import { goalProgress, occurrencesOf, readOutcomes, type GoalEvent } from "@/lib/goalProgress";
import { goalEventSelect } from "@/lib/projectGoals";
import { syncGoogleSoon } from "@/lib/googleCalendarSync";
import { runAfterResponse } from "@/lib/analytics";

/**
 * Autopilot: a background agent that keeps goals moving without being asked.
 *
 * Once a day (a built-in scheduled instruction, kind "autopilot") it:
 *   1. checks every open goal's outcome, not just its tasks: on track, at risk, blocked or stalled,
 *      and whether it is on course for its target date;
 *   2. finds the one thing holding each goal back (a bottleneck): a reply that hasn't come, a step
 *      it waits on, a missed session, nothing on the calendar, a date that has passed;
 *   3. replans: a concrete fix for each, which it makes on its own only for the kinds the user
 *      allowed (human approval controls), and otherwise proposes for one-tap approval;
 *   4. learns: it checks whether the time it booked was kept, prefers the part of the day the user
 *      actually finishes sessions in, stops offering fixes the user keeps skipping, and goes back
 *      to asking first for a kind the user undid twice.
 * Events wake it early (wakeAutopilot): a reply, a follow-up coming due, a missed session, a goal's
 * date or status changing. A goal stuck on someone's reply gets a recovery plan (lib/recovery.ts).
 * It sends email only when the user allowed follow-ups to go out on their own. Every change it
 * makes to the calendar or goals is listed with an Undo.
 */

const DAY_MS = 86_400_000;
const MAX_STEPS_PER_RUN = 6;
const MAX_AUTO_PER_RUN = 3;
const MAX_NEXT_STEP_GOALS = 2;
const LEARNING_DAYS = 56;

// ---------------------------------------------------------------------------
// Settings (human approval controls)

/**
 * What Autopilot may do on its own when the user allows it (all off until they do): calendar fixes,
 * and sending the emails it writes (follow-ups, replies, emails to people who could help). Until
 * a sending permission is on, every email waits in the inbox for the user to press Send. New tasks
 * always wait for the user.
 */
export const AUTO_KINDS = ["reschedule", "book_time", "new_date", "send_nudge", "send_reply", "send_outreach"] as const;
export type AutoKind = (typeof AUTO_KINDS)[number];
export type StepKind = "reschedule" | "book_time" | "new_date" | "next_steps" | "nudge" | "reply_task" | "postpone" | "repurpose" | "resumed" | "reply" | "outreach" | "document";

/** Work Autopilot prepares for the user (lib/autopilotWork.ts): drafts that wait in the inbox, and documents. */
export const PREPARED_KINDS = ["reply", "outreach", "document"] as const;

/** The permission that lets Autopilot make a kind of fix on its own. */
export const PERMISSION_OF: Partial<Record<string, AutoKind>> = {
  reschedule: "reschedule",
  postpone: "reschedule",
  repurpose: "reschedule",
  book_time: "book_time",
  new_date: "new_date",
  nudge: "send_nudge",
};

/** Switches that are on unless the user turns them off. */
export const SWITCHES = ["recovery", "react", "alerts", "replies", "outreach", "fromEmail", "developments"] as const;
export type Switch = (typeof SWITCHES)[number];

/** How often Autopilot builds a document for a goal that needs one: never, at most once a week, or with each daily check. */
export const DOCUMENT_MODES = ["off", "weekly", "check"] as const;
export type DocumentMode = (typeof DOCUMENT_MODES)[number];

export type AutopilotSettings = {
  auto: Record<AutoKind, boolean>;
  /** Kinds Autopilot turned back to "ask first" because the user undid them. */
  demoted: AutoKind[];
  /** Rescue goals stuck on someone's reply (draft the follow-up, find other work, warn about the date). */
  recovery: boolean;
  /** Check right away after a reply, a missed session or a change to a goal, not only once a day. */
  react: boolean;
  /** Email the user when a goal needs rescuing, so they don't have to open Mate-E to find out. */
  alerts: boolean;
  /** Draft a reply when someone writes back (it waits in the inbox unless the user allowed send_reply). */
  replies: boolean;
  /** Draft an email to someone from project memory when a goal needs their help (waits in the inbox unless the user allowed send_outreach). */
  outreach: boolean;
  /** Start the document an email asks for (a proposal, a brief, slides). */
  fromEmail: boolean;
  /** When something new happens for a goal (a reply, an event done, a file, a conversation) and it now needs a deliverable, start it. */
  developments: boolean;
  /** Build briefs, researched documents and presentations for goals that need them. */
  documents: DocumentMode;
  /** When the user last looked at "While you were away". */
  seenAt: string | null;
  /** "While you were away" items the user dismissed (item id and state, so a finished document shows again). */
  awayHidden: string[];
  /** The user cleared "While you were away": nothing from before this shows. */
  awayClearedAt: string | null;
};

export function readSettings(value: unknown): AutopilotSettings {
  const record = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const auto = record.auto && typeof record.auto === "object" ? (record.auto as Record<string, unknown>) : {};
  const demoted = Array.isArray(record.demoted) ? record.demoted.filter((kind): kind is AutoKind => AUTO_KINDS.includes(kind as AutoKind)) : [];
  return {
    auto: Object.fromEntries(AUTO_KINDS.map((kind) => [kind, auto[kind] === true])) as Record<AutoKind, boolean>,
    demoted: [...new Set(demoted)],
    ...(Object.fromEntries(SWITCHES.map((name) => [name, record[name] !== false])) as Record<Switch, boolean>),
    documents: DOCUMENT_MODES.includes(record.documents as DocumentMode) ? (record.documents as DocumentMode) : "weekly",
    seenAt: typeof record.seenAt === "string" && !Number.isNaN(Date.parse(record.seenAt)) ? record.seenAt : null,
    awayHidden: Array.isArray(record.awayHidden) ? record.awayHidden.filter((key): key is string => typeof key === "string").slice(-200) : [],
    awayClearedAt: typeof record.awayClearedAt === "string" && !Number.isNaN(Date.parse(record.awayClearedAt)) ? record.awayClearedAt : null,
  };
}

export async function getSettings(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { autopilotSettings: true } });
  return readSettings(user?.autopilotSettings);
}

export type SettingsChange = { auto?: Partial<Record<AutoKind, boolean>>; documents?: DocumentMode } & Partial<Record<Switch, boolean>>;

export async function updateSettings(userId: string, changes: SettingsChange) {
  const settings = await getSettings(userId);
  for (const kind of AUTO_KINDS) {
    if (typeof changes.auto?.[kind] !== "boolean") continue;
    settings.auto[kind] = changes.auto[kind]!;
    // The user decided again, so the note about switching it back no longer applies.
    settings.demoted = settings.demoted.filter((item) => item !== kind);
  }
  for (const name of SWITCHES) if (typeof changes[name] === "boolean") settings[name] = changes[name]!;
  if (changes.documents && DOCUMENT_MODES.includes(changes.documents)) settings.documents = changes.documents;
  await prisma.user.update({ where: { id: userId }, data: { autopilotSettings: settings as unknown as Prisma.InputJsonValue } });
  return settings;
}

// ---------------------------------------------------------------------------
// Events (event-driven runs)

/** A woken Autopilot won't run again sooner than this after its last run. */
const WAKE_COOLDOWN_MS = 30 * 60_000;

/**
 * Something happened that may change a goal's plan (a reply came, a follow-up came due, a session
 * was missed, a goal's date or status changed): run Autopilot at the next scheduler tick (every 15
 * minutes) instead of waiting for the daily check. Cheap, never throws.
 */
export async function wakeAutopilot(userId: string, now = new Date()) {
  try {
    if (!(await getSettings(userId)).react) return false;
    const woken = await prisma.scheduledInstruction.updateMany({
      where: {
        userId, kind: "autopilot", enabled: true, deletedAt: null,
        nextRunAt: { gt: now },
        OR: [{ lastRunAt: null }, { lastRunAt: { lt: new Date(now.getTime() - WAKE_COOLDOWN_MS) } }],
      },
      data: { nextRunAt: now },
    });
    return woken.count > 0;
  } catch (error) {
    console.warn("[autopilot] wake failed:", error instanceof Error ? error.message : error);
    return false;
  }
}

/** wakeAutopilot after the response is sent, for request handlers. */
export function wakeAutopilotSoon(userId: string) {
  runAfterResponse(() => wakeAutopilot(userId));
}

// ---------------------------------------------------------------------------
// The daily check (a built-in scheduled instruction)

export const AUTOPILOT_SCHEDULE = formatSchedule({ hour: 11, minute: 0, days: [1, 2, 3, 4, 5] });

/** Creates the daily Autopilot check once. One the user deleted stays deleted. */
export async function ensureAutopilot(userId: string, timeZone: string | null) {
  const existing = await prisma.scheduledInstruction.findFirst({ where: { userId, kind: "autopilot" }, orderBy: { createdAt: "asc" } });
  if (existing) return existing.deletedAt ? null : existing;
  const zone = timeZone
    || (await prisma.scheduledInstruction.findFirst({ where: { userId, kind: "briefing", deletedAt: null }, select: { timeZone: true } }))?.timeZone
    || "UTC";
  const created = await prisma.scheduledInstruction.create({
    data: {
      userId,
      kind: "autopilot",
      title: "Autopilot",
      instruction: "Check every goal, find what is holding it back, and fix it or suggest a fix.",
      schedule: AUTOPILOT_SCHEDULE,
      timeZone: zone,
      nextRunAt: nextRunAt(AUTOPILOT_SCHEDULE, zone, new Date()),
      enabled: true,
      // Results show on the Do page; email only if the user turns it on.
      emailEnabled: false,
    },
  });
  // Two first requests at once can both create one; keep the oldest.
  const all = await prisma.scheduledInstruction.findMany({ where: { userId, kind: "autopilot" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (all.length > 1) {
    await prisma.scheduledInstruction.deleteMany({ where: { id: { in: all.slice(1).map((item) => item.id) } } });
    return prisma.scheduledInstruction.findUniqueOrThrow({ where: { id: all[0].id } });
  }
  return created;
}

// ---------------------------------------------------------------------------
// Goal health and bottlenecks

export type GoalStatus = "on_track" | "at_risk" | "blocked" | "stalled";
export type BottleneckKind = "dependency" | "waiting" | "deadline_wait" | "asked" | "past_target" | "missed" | "unscheduled" | "slipping";

/** A goal still waiting on someone this close to its date is at risk, even before the follow-up is due. */
export const RECOVERY_WINDOW_DAYS = 5;

export type GoalHealth = {
  id: string;
  title: string;
  projectId: string;
  projectTitle: string;
  status: GoalStatus;
  /** Outcome, not task count: is it on course for its date? */
  forecast: string;
  share: number | null;
  done: number;
  planned: number;
  doneThisWeek: number;
  doneLastWeek: number;
  targetDate: string | null;
  nextStart: string | null;
  bottleneck: { kind: BottleneckKind; text: string } | null;
};

export type GoalRow = Awaited<ReturnType<typeof loadGoals>>[number];
export type FollowUpRow = {
  id: string; taskId: string; contactName: string; contactEmail: string | null; channel: string; status: string; waitUntil: Date; lastContactAt: Date | null;
  nudgeCount: number; expectedBy: Date | null; replyKind: string | null; replyNote: string | null; repliedAt: Date | null; replySeenAt: Date | null;
};
const followUpRowSelect = {
  id: true, taskId: true, contactName: true, contactEmail: true, channel: true, status: true, waitUntil: true, lastContactAt: true,
  nudgeCount: true, expectedBy: true, replyKind: true, replyNote: true, repliedAt: true, replySeenAt: true,
} as const;

async function loadGoals(userId: string) {
  return prisma.planTask.findMany({
    where: { userId, deletedAt: null, parentId: null, status: { not: "DONE" }, project: { deletedAt: null, status: "ACTIVE" } },
    orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: 30,
    select: {
      id: true, title: true, description: true, dueAt: true, status: true, estimateMinutes: true, createdAt: true,
      project: { select: { id: true, title: true, goal: true } },
      dependsOn: { select: { title: true, status: true, deletedAt: true } },
      subtasks: { where: { deletedAt: null }, select: { id: true, title: true, status: true, dependsOnId: true } },
    },
  });
}

export type Inputs = {
  goals: GoalRow[];
  events: Map<string, GoalEvent[]>;
  followUps: Map<string, FollowUpRow[]>;
};

async function loadInputs(userId: string): Promise<Inputs> {
  const goals = await loadGoals(userId);
  const ownerOf = new Map<string, string>();
  for (const goal of goals) {
    ownerOf.set(goal.id, goal.id);
    for (const sub of goal.subtasks) ownerOf.set(sub.id, goal.id);
  }
  const ids = [...ownerOf.keys()];
  const [eventRows, followUpRows] = ids.length
    ? await Promise.all([
        prisma.calendarEvent.findMany({ where: { userId, deletedAt: null, taskId: { in: ids } }, select: goalEventSelect, take: 2000 }),
        prisma.followUp.findMany({
          // Still waiting, or a reply that asked the user for something they haven't looked at yet.
          where: { userId, deletedAt: null, taskId: { in: ids }, OR: [{ status: { in: ["WAITING", "DUE"] } }, { status: "REPLIED", replyKind: "action", replySeenAt: null }] },
          select: followUpRowSelect,
        }),
      ])
    : [[], []];
  const events = new Map<string, GoalEvent[]>();
  for (const event of eventRows) {
    const goalId = ownerOf.get(event.taskId!)!;
    events.set(goalId, [...(events.get(goalId) ?? []), event]);
  }
  const followUps = new Map<string, FollowUpRow[]>();
  for (const item of followUpRows) {
    const goalId = ownerOf.get(item.taskId)!;
    followUps.set(goalId, [...(followUps.get(goalId) ?? []), item]);
  }
  return { goals, events, followUps };
}

/** Missed (or never checked off) one-off sessions with nothing booked after them: the goal stopped moving. */
function missedSessions(events: GoalEvent[], now: Date) {
  const ahead = events.some((event) => !event.allDay && (event.endsAt > now || (event.recurrence !== "NONE" && (!event.recurrenceUntil || event.recurrenceUntil > now))));
  if (ahead) return [];
  const since = new Date(now.getTime() - 7 * DAY_MS);
  return events
    .filter((event) => !event.allDay && event.recurrence === "NONE" && event.endsAt <= now && event.endsAt > since)
    .map((event) => ({ event, occurrence: occurrencesOf(event, now)[0] }))
    .filter((entry) => entry.occurrence && entry.occurrence.outcome !== "done")
    .sort((a, b) => b.event.endsAt.getTime() - a.event.endsAt.getTime());
}

export const shortDate = (date: Date, timeZone: string) => new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(date);
export const slotLabel = (start: Date, end: Date, timeZone: string) => {
  const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(start);
  const time = (date: Date) => new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(date);
  return `${day} ${time(start)} to ${time(end)}`;
};

function doneBetween(events: GoalEvent[], from: Date, to: Date) {
  let count = 0;
  for (const event of events) {
    if (event.allDay) continue;
    for (const occurrence of occurrencesOf(event, to)) if (occurrence.outcome === "done" && occurrence.start >= from && occurrence.start < to) count++;
  }
  return count;
}

export function assessGoal(goal: GoalRow, inputs: Inputs, now: Date, timeZone: string): GoalHealth & { missed: ReturnType<typeof missedSessions>; followUp: FollowUpRow | null; waitingOn: FollowUpRow | null } {
  const events = inputs.events.get(goal.id) ?? [];
  const followUps = inputs.followUps.get(goal.id) ?? [];
  const progress = goalProgress(events, now);
  const missed = missedSessions(events, now);
  const due = followUps.find((item) => item.status === "DUE") ?? null;
  const waitingOn = due ?? followUps.find((item) => item.status === "WAITING") ?? null;
  const asked = followUps.find((item) => item.status === "REPLIED" && item.replyKind === "action" && item.repliedAt && !item.replySeenAt) ?? null;
  const ended = events.flatMap((event) => (event.allDay ? [] : occurrencesOf(event, now))).filter((item) => item.end <= now && item.end > new Date(now.getTime() - 21 * DAY_MS));
  const slipped = ended.filter((item) => item.outcome !== "done").length;

  let status: GoalStatus = "on_track";
  let bottleneck: GoalHealth["bottleneck"] = null;
  let followUp: FollowUpRow | null = null;
  if (goal.dependsOn && !goal.dependsOn.deletedAt && goal.dependsOn.status !== "DONE") {
    status = "blocked";
    bottleneck = { kind: "dependency", text: `Waits on \u201c${goal.dependsOn.title}\u201d being done first` };
  } else if (asked) {
    status = "blocked";
    followUp = asked;
    bottleneck = { kind: "asked", text: `${asked.contactName} asked you to ${(asked.replyNote || "reply").replace(/^\w/, (c) => c.toLowerCase())}` };
  } else if (due) {
    status = "blocked";
    followUp = due;
    bottleneck = { kind: "waiting", text: `No reply from ${due.contactName}${due.lastContactAt ? ` since ${shortDate(due.lastContactAt, timeZone)}` : ""}` };
  } else if (waitingOn && goal.dueAt && goal.dueAt.getTime() - now.getTime() < RECOVERY_WINDOW_DAYS * DAY_MS) {
    status = goal.dueAt < now ? "blocked" : "at_risk";
    followUp = waitingOn;
    bottleneck = { kind: "deadline_wait", text: `Still waiting on ${waitingOn.contactName}, and it's due ${shortDate(goal.dueAt, timeZone)}` };
  } else if (goal.dueAt && goal.dueAt < now) {
    status = "at_risk";
    bottleneck = { kind: "past_target", text: `Past its target date (${shortDate(goal.dueAt, timeZone)})` };
  } else if (missed.length) {
    status = "at_risk";
    bottleneck = { kind: "missed", text: `${missed[0].occurrence.outcome === "missed" ? "Missed" : "Not checked off"}: \u201c${missed[0].event.title}\u201d, with nothing booked after it` };
  } else if (!progress.upcoming && now.getTime() - goal.createdAt.getTime() > 3_600_000) {
    status = "stalled";
    bottleneck = { kind: "unscheduled", text: "Nothing on the calendar, so it isn't moving" };
  } else if (ended.length >= 3 && slipped / ended.length > 0.5) {
    status = "at_risk";
    bottleneck = { kind: "slipping", text: `${slipped} of its last ${ended.length} sessions slipped` };
  }

  const nextStart = progress.next ? new Date(progress.next.start) : null;
  const forecast = !goal.dueAt
    ? status === "on_track" ? "Moving, no target date" : "No target date"
    : goal.dueAt < now
      ? `${Math.max(1, Math.round((now.getTime() - goal.dueAt.getTime()) / DAY_MS))} day${Math.round((now.getTime() - goal.dueAt.getTime()) / DAY_MS) > 1 ? "s" : ""} past its date`
      : status === "on_track" && nextStart && nextStart <= goal.dueAt
        ? `On course for ${shortDate(goal.dueAt, timeZone)}`
        : `At risk for ${shortDate(goal.dueAt, timeZone)}`;

  return {
    id: goal.id,
    title: goal.title,
    projectId: goal.project.id,
    projectTitle: goal.project.title,
    status,
    forecast,
    share: progress.share,
    done: progress.done,
    planned: progress.planned,
    doneThisWeek: progress.doneThisWeek,
    doneLastWeek: doneBetween(events, new Date(now.getTime() - 14 * DAY_MS), new Date(now.getTime() - 7 * DAY_MS)),
    targetDate: goal.dueAt?.toISOString() ?? null,
    nextStart: progress.next?.start ?? null,
    bottleneck,
    missed,
    followUp,
    waitingOn,
  };
}

export type AssessedGoal = { goal: GoalRow; health: ReturnType<typeof assessGoal> };

export const STATUS_ORDER: Record<GoalStatus, number> = { blocked: 0, at_risk: 1, stalled: 2, on_track: 3 };

export async function goalHealth(userId: string, timeZone: string, now = new Date()) {
  const inputs = await loadInputs(userId);
  return inputs.goals
    .map((goal) => assessGoal(goal, inputs, now, timeZone))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
}

// ---------------------------------------------------------------------------
// Learning

type Bucket = "morning" | "afternoon" | "evening";
const BUCKET_LABEL: Record<Bucket, string> = { morning: "morning", afternoon: "afternoon", evening: "evening" };
const bucketOf = (minutes: number): Bucket => (minutes < 12 * 60 ? "morning" : minutes < 17 * 60 ? "afternoon" : "evening");

export type Learning = {
  buckets: Record<Bucket, { done: number; total: number }>;
  /** The part of the day the user clearly finishes more sessions in, if any. */
  best: Bucket | null;
  /** Booked or moved sessions Autopilot made, and how many were kept. */
  fixes: { kept: number; checked: number };
  /** Goal and kind pairs the user keeps skipping, left alone for now. */
  skipped: Set<string>;
  demoted: AutoKind[];
};

async function learn(userId: string, now: Date, settings: AutopilotSettings): Promise<Learning> {
  const since = new Date(now.getTime() - LEARNING_DAYS * DAY_MS);
  const [events, steps] = await Promise.all([
    prisma.calendarEvent.findMany({
      where: { userId, deletedAt: null, allDay: false, taskId: { not: null }, OR: [{ startsAt: { gte: since } }, { recurrence: { not: "NONE" } }] },
      select: goalEventSelect,
      take: 1500,
    }),
    prisma.autopilotStep.findMany({ where: { userId, createdAt: { gte: new Date(now.getTime() - 60 * DAY_MS) } }, select: { goalId: true, kind: true, status: true, auto: true, outcome: true, resolvedAt: true, createdAt: true } }),
  ]);
  const buckets: Learning["buckets"] = { morning: { done: 0, total: 0 }, afternoon: { done: 0, total: 0 }, evening: { done: 0, total: 0 } };
  for (const event of events) {
    for (const occurrence of occurrencesOf(event, now)) {
      if (occurrence.start < since || occurrence.end > now || !occurrence.outcome) continue;
      const bucket = buckets[bucketOf(localDay(occurrence.start, event.timezone || "UTC").minutes)];
      bucket.total++;
      if (occurrence.outcome === "done") bucket.done++;
    }
  }
  const rated = (Object.keys(buckets) as Bucket[])
    .filter((key) => buckets[key].total >= 4)
    .map((key) => ({ key, rate: buckets[key].done / buckets[key].total }))
    .sort((a, b) => b.rate - a.rate);
  const best = rated.length >= 2 && rated[0].rate - rated[1].rate >= 0.15 ? rated[0].key : null;

  const checked = steps.filter((step) => step.outcome === "worked" || step.outcome === "missed");
  const skipped = new Set<string>();
  const skipCounts = new Map<string, number>();
  for (const step of steps) {
    if (step.status !== "SKIPPED" || !step.resolvedAt) continue;
    const age = now.getTime() - step.resolvedAt.getTime();
    const key = `${step.goalId}:${step.kind}`;
    if (age < 3 * DAY_MS) skipped.add(key);
    if (age < 14 * DAY_MS) skipCounts.set(key, (skipCounts.get(key) ?? 0) + 1);
  }
  for (const [key, count] of skipCounts) if (count >= 2) skipped.add(key);

  // A kind the user undid twice in a month goes back to "ask first".
  const demoted = [...settings.demoted];
  for (const kind of AUTO_KINDS) {
    const undone = steps.filter((step) => PERMISSION_OF[step.kind] === kind && step.auto && step.status === "UNDONE" && step.resolvedAt && now.getTime() - step.resolvedAt.getTime() < 30 * DAY_MS).length;
    if (settings.auto[kind] && undone >= 2 && !demoted.includes(kind)) demoted.push(kind);
  }
  return { buckets, best, fixes: { kept: checked.filter((step) => step.outcome === "worked").length, checked: checked.length }, skipped, demoted };
}

/** What Autopilot has learned, in plain words for the card. */
export function learningNotes(learning: Learning) {
  const notes: string[] = [];
  if (learning.best) {
    const rate = (bucket: Bucket) => Math.round((learning.buckets[bucket].done / learning.buckets[bucket].total) * 100);
    const others = (Object.keys(learning.buckets) as Bucket[]).filter((key) => key !== learning.best && learning.buckets[key].total >= 4);
    notes.push(`You finish ${rate(learning.best)}% of ${BUCKET_LABEL[learning.best]} sessions${others.length ? `, against ${others.map((key) => `${rate(key)}% in the ${BUCKET_LABEL[key]}`).join(" and ")}` : ""}. Autopilot books the ${BUCKET_LABEL[learning.best]} first.`);
  }
  if (learning.fixes.checked >= 2) notes.push(`Of the sessions Autopilot booked or moved, you kept ${learning.fixes.kept} of ${learning.fixes.checked}.`);
  const labels: Record<AutoKind, string> = { reschedule: "moving sessions", book_time: "booking time", new_date: "moving target dates", send_nudge: "sending follow-ups", send_reply: "sending replies", send_outreach: "sending emails to new people" };
  for (const kind of learning.demoted) notes.push(`Autopilot asks before ${labels[kind]} again, because you undid it twice.`);
  if (learning.skipped.size) notes.push(`${learning.skipped.size} suggestion${learning.skipped.size === 1 ? " you skipped is" : "s you skipped are"} on hold for now.`);
  return notes;
}

/** Mark booked or moved sessions as kept or missed once they have happened. */
async function checkOutcomes(userId: string, now: Date) {
  const open = await prisma.autopilotStep.findMany({
    where: { userId, status: "APPLIED", outcome: null, kind: { in: ["reschedule", "book_time"] }, createdAt: { gte: new Date(now.getTime() - 30 * DAY_MS) } },
    select: { id: true, payload: true },
    take: 50,
  });
  for (const step of open) {
    const eventId = (step.payload as { newEventId?: unknown })?.newEventId;
    if (typeof eventId !== "string") continue;
    const event = await prisma.calendarEvent.findFirst({ where: { id: eventId, userId }, select: { ...goalEventSelect, deletedAt: true } });
    if (!event || event.deletedAt) {
      await prisma.autopilotStep.update({ where: { id: step.id }, data: { outcome: "missed" } });
      continue;
    }
    const occurrence = occurrencesOf(event, now)[0];
    if (!occurrence || occurrence.end > now) continue;
    if (occurrence.outcome === "done") await prisma.autopilotStep.update({ where: { id: step.id }, data: { outcome: "worked" } });
    else if (occurrence.outcome === "missed" || now.getTime() - occurrence.end.getTime() > 2 * DAY_MS) await prisma.autopilotStep.update({ where: { id: step.id }, data: { outcome: "missed" } });
  }
}

// ---------------------------------------------------------------------------
// Replanning: a fix per bottleneck

export type Candidate = {
  goalId: string; projectId: string; kind: StepKind; problem: string; title: string; detail: string | null; payload: Record<string, unknown>;
  /** Part of a recovery plan for this follow-up. */
  recoveryKey?: string;
  /** PREPARING: the work queue still has to draft it. */
  status?: "PROPOSED" | "PREPARING";
};

/** A free slot after `from` (default: half an hour from now) and before `limit`, in the part of the day the user finishes sessions in when that is known. */
export async function pickSlot(ctx: ToolContext, minutes: number, limit: Date, learning: Learning, taken: Array<{ start: Date; end: Date }>, now: Date, from?: Date) {
  const start = new Date(Math.max(now.getTime() + 30 * 60_000, from?.getTime() ?? 0));
  const to = limit > start ? limit : new Date(start.getTime() + 7 * DAY_MS);
  const slots = await findFreeSlots(ctx, { from: start, to, durationMinutes: minutes, count: 12, extraBusy: taken }).catch(() => []);
  if (!slots.length) return null;
  const preferred = learning.best ? slots.find((slot) => bucketOf(localDay(slot.start, ctx.timeZone).minutes) === learning.best) : null;
  // Only wait for the better part of the day if it comes within two days of the first free time.
  const pick = preferred && preferred.start.getTime() - slots[0].start.getTime() < 2 * DAY_MS ? preferred : slots[0];
  return { slot: pick, learned: pick === preferred && learning.best ? learning.best : null };
}

function newTargetDate(goal: GoalRow, health: GoalHealth, now: Date, timeZone: string) {
  const base = Math.max(now.getTime() + 7 * DAY_MS, health.nextStart ? new Date(health.nextStart).getTime() + DAY_MS : 0);
  const day = localDay(new Date(base), timeZone);
  const keep = goal.dueAt ? localDay(goal.dueAt, timeZone).minutes : 17 * 60;
  return zonedTimeToUtc(day.year, day.month, day.day, Math.floor(keep / 60), keep % 60, timeZone);
}

async function suggestNextSteps(userId: string, goal: GoalRow) {
  const done = goal.subtasks.filter((sub) => sub.status === "DONE").map((sub) => sub.title);
  const facts = [
    `Goal: ${goal.title}`,
    goal.description ? `Notes: ${goal.description.slice(0, 400)}` : "",
    `Project: ${goal.project.title}${goal.project.goal ? ` (aim: ${goal.project.goal.slice(0, 200)})` : ""}`,
    done.length ? `Already done: ${done.slice(0, 8).join("; ")}` : "Nothing done yet.",
  ].filter(Boolean).join("\n");
  const result = await callLLMResult(
    [
      { role: "system", content: "You plan work for a busy professional. Given a goal that has stalled, return the next three concrete steps that would move it forward, in order. Each step starts with a verb, is doable in one sitting, and is at most 70 characters. No numbering. Return JSON: {\"steps\": [\"...\", \"...\", \"...\"]}" },
      { role: "user", content: facts },
    ],
    300,
    0.4,
    { responseFormat: { type: "json_object" }, timeoutMs: 15_000, run: { feature: "autopilot", trigger: "schedule", userId } }
  );
  if (!result.ok) return [];
  try {
    const parsed = JSON.parse(result.content) as { steps?: unknown };
    return (Array.isArray(parsed.steps) ? parsed.steps : [])
      .filter((step): step is string => typeof step === "string")
      .map((step) => step.replace(/^\s*(\d+[.)]|[-*\u2022])\s*/, "").replace(/\s+/g, " ").trim().slice(0, 120))
      .filter(Boolean)
      .slice(0, 3);
  } catch {
    return [];
  }
}

const MAX_RECOVERIES_PER_RUN = 2;

async function planFixes(userId: string, timeZone: string, now: Date, learning: Learning, settings: AutopilotSettings) {
  const inputs = await loadInputs(userId);
  const health = inputs.goals.map((goal) => ({ goal, health: assessGoal(goal, inputs, now, timeZone) }));
  health.sort((a, b) => STATUS_ORDER[a.health.status] - STATUS_ORDER[b.health.status]);
  const taken: Array<{ start: Date; end: Date }> = [];
  const candidates: Candidate[] = [];
  let nextStepGoals = 0;
  let recoveries = 0;
  const held = (goalId: string, kind: StepKind) => learning.skipped.has(`${goalId}:${kind}`);
  // Follow-ups still waiting: a recovery plan for any other one is out of date.
  const activeKeys = new Set([...inputs.followUps.values()].flat().filter((item) => item.status === "WAITING" || item.status === "DUE").map((item) => item.id));

  for (const { goal, health: item } of health) {
    if (candidates.length >= MAX_STEPS_PER_RUN) break;
    const bottleneck = item.bottleneck;
    if (!bottleneck) continue;
    const ctx: ToolContext = { userId, projectId: goal.project.id, projectTitle: goal.project.title, timeZone, email: null };
    const base = { goalId: goal.id, projectId: goal.project.id, problem: bottleneck.text };

    // Project recovery: the goal can't move until someone replies.
    if (settings.recovery && (bottleneck.kind === "waiting" || bottleneck.kind === "deadline_wait") && item.waitingOn) {
      if (recoveries >= MAX_RECOVERIES_PER_RUN) continue;
      recoveries++;
      const { planRecovery } = await import("@/lib/recovery");
      const plan = await planRecovery({ userId, timeZone, now, goal, followUp: item.waitingOn, events: inputs.events.get(goal.id) ?? [], learning, taken, held, settings });
      candidates.push(...plan);
      continue;
    }

    if (bottleneck.kind === "waiting" && item.followUp && !held(goal.id, "nudge")) {
      candidates.push({ ...base, kind: "nudge", title: `Nudge ${item.followUp.contactName}`, detail: "Mate-E drafts the follow-up. You read it and choose when it goes.", payload: { followUpId: item.followUp.id } });
    } else if (bottleneck.kind === "asked" && item.followUp && !held(goal.id, "reply_task")) {
      candidates.push({ ...base, kind: "reply_task", title: "Add what they asked for as a task", detail: null, payload: { followUpId: item.followUp.id } });
    } else if (bottleneck.kind === "past_target" && !held(goal.id, "new_date")) {
      const date = newTargetDate(goal, item, now, timeZone);
      candidates.push({ ...base, kind: "new_date", title: `Move the target to ${shortDate(date, timeZone)}`, detail: item.nextStart ? "After its next booked session, so the date is one you can keep." : "A week out, so there is time to finish.", payload: { dueAt: date.toISOString() } });
    } else if (bottleneck.kind === "missed" && item.missed[0] && !held(goal.id, "reschedule")) {
      const { event, occurrence } = item.missed[0];
      const minutes = Math.max(15, Math.round((event.endsAt.getTime() - event.startsAt.getTime()) / 60_000));
      const picked = await pickSlot(ctx, minutes, goal.dueAt ?? new Date(now.getTime() + 7 * DAY_MS), learning, taken, now);
      if (picked) {
        taken.push(picked.slot);
        candidates.push({
          ...base, kind: "reschedule",
          title: `Move \u201c${event.title}\u201d to ${slotLabel(picked.slot.start, picked.slot.end, timeZone)}`,
          detail: picked.learned ? `The next free ${picked.learned}, when you get most sessions done.` : "The next free time of the same length.",
          payload: { eventId: event.id, date: occurrence.date, slotStart: picked.slot.start.toISOString(), slotEnd: picked.slot.end.toISOString() },
        });
      }
    } else if (bottleneck.kind === "unscheduled") {
      const openSteps = goal.subtasks.filter((sub) => sub.status !== "DONE");
      if (!openSteps.length && nextStepGoals < MAX_NEXT_STEP_GOALS && !held(goal.id, "next_steps")) {
        nextStepGoals++;
        const steps = await suggestNextSteps(userId, goal);
        if (steps.length) candidates.push({ ...base, kind: "next_steps", title: `Add ${steps.length} next step${steps.length === 1 ? "" : "s"}`, detail: steps.join(" \u2192 "), payload: { steps } });
      }
      if (!held(goal.id, "book_time")) {
        const minutes = Math.min(120, Math.max(30, goal.estimateMinutes ?? 60));
        const picked = await pickSlot(ctx, minutes, goal.dueAt ?? new Date(now.getTime() + 7 * DAY_MS), learning, taken, now);
        if (picked) {
          taken.push(picked.slot);
          candidates.push({
            ...base, kind: "book_time",
            title: `Book ${slotLabel(picked.slot.start, picked.slot.end, timeZone)}`,
            detail: picked.learned ? `A free ${picked.learned} slot, when you get most sessions done.` : goal.dueAt ? `Free time before ${shortDate(goal.dueAt, timeZone)}.` : "The next free time on your calendar.",
            payload: { slotStart: picked.slot.start.toISOString(), slotEnd: picked.slot.end.toISOString(), title: openSteps[0]?.title ?? goal.title },
          });
        }
      }
    }
  }
  // A recovery plan stays whole, so it may run past the usual cap.
  const capped = candidates.filter((candidate, index) => candidate.recoveryKey || index < MAX_STEPS_PER_RUN);
  // Drafts and documents Autopilot prepares in the background (an email to someone who can help, a brief or a deck).
  const { planPreparedWork } = await import("@/lib/autopilotWork");
  const prepared = await planPreparedWork(userId, health, settings, learning, now).catch((error) => {
    console.warn("[autopilot] planning prepared work failed:", error instanceof Error ? error.message : error);
    return [] as Candidate[];
  });
  return { candidates: [...capped, ...prepared], health: health.map((entry) => entry.health), activeKeys };
}

// ---------------------------------------------------------------------------
// Applying, skipping and undoing a fix

export class AutopilotError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

type StepRecord = { id: string; userId: string; goalId: string; projectId: string | null; kind: string; payload: Prisma.JsonValue };

async function freeOrNext(ctx: ToolContext, start: Date, end: Date, limit: Date, now: Date) {
  const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
  if (start > now && (await findFreeSlots(ctx, { from: start, to: end, durationMinutes: minutes, count: 1 })).length) return { start, end };
  const [slot] = await findFreeSlots(ctx, { from: now, to: limit > now ? limit : new Date(now.getTime() + 7 * DAY_MS), durationMinutes: minutes, count: 1 });
  return slot ?? null;
}

async function applyStep(step: StepRecord, timeZone: string, now = new Date()) {
  const payload = (step.payload ?? {}) as Record<string, unknown>;
  const goal = await prisma.planTask.findFirst({ where: { id: step.goalId, userId: step.userId, deletedAt: null }, select: { id: true, title: true, dueAt: true, projectId: true } });
  if (!goal) throw new AutopilotError("That goal no longer exists.", 404);
  const ctx: ToolContext = { userId: step.userId, projectId: goal.projectId, projectTitle: "", timeZone, email: null };
  const limit = goal.dueAt && goal.dueAt > now ? goal.dueAt : new Date(now.getTime() + 7 * DAY_MS);

  if (step.kind === "reschedule") {
    const old = await prisma.calendarEvent.findFirst({
      where: { id: String(payload.eventId), userId: step.userId, deletedAt: null },
      select: { id: true, title: true, description: true, projectId: true, outcomes: true, reminderMinutes: true, reminderEmail: true },
    });
    if (!old) throw new AutopilotError("That session no longer exists.", 404);
    const slot = await freeOrNext(ctx, new Date(String(payload.slotStart)), new Date(String(payload.slotEnd)), limit, now);
    if (!slot) throw new AutopilotError("There is no free time before the goal's date. Pick a time on the calendar.", 409);
    const event = await prisma.calendarEvent.create({
      data: { userId: step.userId, projectId: old.projectId, taskId: goal.id, title: old.title, description: old.description, startsAt: slot.start, endsAt: slot.end, timezone: timeZone, reminderMinutes: old.reminderMinutes, reminderEmail: old.reminderEmail },
      select: { id: true },
    });
    const date = String(payload.date);
    const outcomes = readOutcomes(old.outcomes);
    const oldOutcome = outcomes[date] ?? null;
    if (oldOutcome !== "missed") {
      outcomes[date] = "missed";
      await prisma.calendarEvent.update({ where: { id: old.id }, data: { outcomes } });
    }
    syncGoogleSoon(step.userId);
    return { undo: { kind: "event", eventId: event.id, oldEventId: old.id, oldDate: date, oldOutcome }, payload: { ...payload, newEventId: event.id }, message: `Moved \u201c${old.title}\u201d to ${slotLabel(slot.start, slot.end, timeZone)}` };
  }

  if (step.kind === "book_time") {
    const slot = await freeOrNext(ctx, new Date(String(payload.slotStart)), new Date(String(payload.slotEnd)), limit, now);
    if (!slot) throw new AutopilotError("There is no free time before the goal's date. Pick a time on the calendar.", 409);
    const title = typeof payload.title === "string" && payload.title ? payload.title : goal.title;
    // Time for one step of the goal (work that doesn't wait on a reply) is linked to that step.
    const stepTask = typeof payload.taskId === "string"
      ? await prisma.planTask.findFirst({ where: { id: payload.taskId, userId: step.userId, deletedAt: null, status: { not: "DONE" } }, select: { id: true } })
      : null;
    const event = await prisma.calendarEvent.create({
      data: { userId: step.userId, projectId: goal.projectId, taskId: stepTask?.id ?? goal.id, title, startsAt: slot.start, endsAt: slot.end, timezone: timeZone },
      select: { id: true },
    });
    syncGoogleSoon(step.userId);
    return { undo: { kind: "event", eventId: event.id }, payload: { ...payload, newEventId: event.id }, message: `Booked ${slotLabel(slot.start, slot.end, timeZone)} for \u201c${goal.title}\u201d` };
  }

  if (step.kind === "new_date") {
    const dueAt = new Date(String(payload.dueAt));
    if (Number.isNaN(dueAt.getTime())) throw new AutopilotError("That date isn't valid.");
    await prisma.planTask.update({ where: { id: goal.id }, data: { dueAt } });
    return { undo: { kind: "due", taskId: goal.id, dueAt: goal.dueAt?.toISOString() ?? null }, payload, message: `Moved the target for \u201c${goal.title}\u201d to ${shortDate(dueAt, timeZone)}` };
  }

  if (step.kind === "next_steps") {
    const steps = Array.isArray(payload.steps) ? payload.steps.filter((title): title is string => typeof title === "string").slice(0, 5) : [];
    if (!steps.length) throw new AutopilotError("There are no steps to add.");
    const { createTask } = await import("@/lib/tasks");
    const taskIds: string[] = [];
    for (const title of steps) taskIds.push((await createTask(step.userId, goal.projectId, { title, parentId: goal.id }, "ai")).id);
    return { undo: { kind: "tasks", taskIds }, payload, message: `Added ${taskIds.length} step${taskIds.length === 1 ? "" : "s"} to \u201c${goal.title}\u201d` };
  }

  if (step.kind === "reply_task") {
    const { taskFromReply } = await import("@/lib/followUps");
    const { taskId, title } = await taskFromReply(step.userId, String(payload.followUpId));
    return { undo: { kind: "tasks", taskIds: [taskId] }, payload, message: `Added \u201c${title}\u201d` };
  }

  if (step.kind === "postpone") {
    // A session that needs the reply moves to after it is expected.
    const event = await prisma.calendarEvent.findFirst({ where: { id: String(payload.eventId), userId: step.userId, deletedAt: null, recurrence: "NONE" }, select: { id: true, title: true, startsAt: true, endsAt: true } });
    if (!event) throw new AutopilotError("That session no longer exists.", 404);
    const after = new Date(String(payload.after));
    const from = Number.isNaN(after.getTime()) ? now : new Date(Math.max(after.getTime(), now.getTime()));
    const planned = new Date(String(payload.slotStart));
    const minutes = Math.round((event.endsAt.getTime() - event.startsAt.getTime()) / 60_000);
    const later = goal.dueAt && goal.dueAt > from ? goal.dueAt : new Date(from.getTime() + 7 * DAY_MS);
    const slot = planned >= from
      ? await freeOrNext(ctx, planned, new Date(String(payload.slotEnd)), later, from)
      : (await findFreeSlots(ctx, { from, to: later, durationMinutes: minutes, count: 1, excludeEventId: event.id }))[0] ?? null;
    if (!slot) throw new AutopilotError("There is no free time after the reply is expected. Pick a time on the calendar.", 409);
    await prisma.calendarEvent.update({ where: { id: event.id }, data: { startsAt: slot.start, endsAt: slot.end } });
    syncGoogleSoon(step.userId);
    return { undo: { kind: "move", eventId: event.id, startsAt: event.startsAt.toISOString(), endsAt: event.endsAt.toISOString() }, payload, message: `Moved \u201c${event.title}\u201d to ${slotLabel(slot.start, slot.end, timeZone)}, after the reply` };
  }

  if (step.kind === "repurpose") {
    // A booked session goes to a step that doesn't need the reply, so the time isn't lost.
    const event = await prisma.calendarEvent.findFirst({ where: { id: String(payload.eventId), userId: step.userId, deletedAt: null }, select: { id: true, title: true, taskId: true, startsAt: true, endsAt: true } });
    if (!event) throw new AutopilotError("That session no longer exists.", 404);
    const task = await prisma.planTask.findFirst({ where: { id: String(payload.taskId), userId: step.userId, deletedAt: null, status: { not: "DONE" } }, select: { id: true, title: true } });
    if (!task) throw new AutopilotError("That step is already done or gone.", 404);
    await prisma.calendarEvent.update({ where: { id: event.id }, data: { title: task.title.slice(0, 200), taskId: task.id } });
    syncGoogleSoon(step.userId);
    return { undo: { kind: "retitle", eventId: event.id, title: event.title, taskId: event.taskId }, payload, message: `${slotLabel(event.startsAt, event.endsAt, timeZone)} now goes to \u201c${task.title}\u201d` };
  }

  // A nudge is drafted by the work queue and sent from the approval inbox, by the user (or on its own, if allowed).
  throw new AutopilotError("Open the inbox on the Do page to read and send this.");
}

async function undoChange(userId: string, raw: unknown) {
  const token = (raw ?? {}) as { kind?: string; eventId?: string; oldEventId?: string; oldDate?: string; oldOutcome?: string | null; taskId?: string | null; dueAt?: string | null; taskIds?: unknown; startsAt?: string; endsAt?: string; title?: string };
  const now = new Date();
  if (token.kind === "move" && token.eventId && token.startsAt && token.endsAt) {
    await prisma.calendarEvent.updateMany({ where: { id: token.eventId, userId, deletedAt: null }, data: { startsAt: new Date(token.startsAt), endsAt: new Date(token.endsAt) } });
    syncGoogleSoon(userId);
  } else if (token.kind === "retitle" && token.eventId && token.title) {
    await prisma.calendarEvent.updateMany({ where: { id: token.eventId, userId, deletedAt: null }, data: { title: token.title, taskId: token.taskId ?? null } });
    syncGoogleSoon(userId);
  } else if (token.kind === "event" && token.eventId) {
    await prisma.calendarEvent.updateMany({ where: { id: token.eventId, userId, deletedAt: null }, data: { deletedAt: now } });
    if (token.oldEventId && token.oldDate) {
      const old = await prisma.calendarEvent.findFirst({ where: { id: token.oldEventId, userId }, select: { id: true, outcomes: true } });
      if (old) {
        const outcomes = readOutcomes(old.outcomes);
        if (token.oldOutcome === "missed") outcomes[token.oldDate] = "missed";
        else delete outcomes[token.oldDate];
        await prisma.calendarEvent.update({ where: { id: old.id }, data: { outcomes } });
      }
    }
    syncGoogleSoon(userId);
  } else if (token.kind === "due" && token.taskId) {
    await prisma.planTask.updateMany({ where: { id: token.taskId, userId }, data: { dueAt: token.dueAt ? new Date(token.dueAt) : null } });
  } else if (token.kind === "tasks" && Array.isArray(token.taskIds)) {
    const ids = token.taskIds.filter((id): id is string => typeof id === "string");
    await prisma.planTask.updateMany({ where: { id: { in: ids }, userId, deletedAt: null }, data: { deletedAt: now } });
  } else {
    throw new AutopilotError("Nothing to undo.");
  }
}

/** Apply a proposed fix on Autopilot's own authority (the caller checked the permission). */
export async function autoApplyStep(stepId: string, timeZone: string, now = new Date()) {
  const claimed = await prisma.autopilotStep.updateMany({ where: { id: stepId, status: "PROPOSED" }, data: { status: "APPLYING" } });
  if (!claimed.count) return null;
  const step = await prisma.autopilotStep.findUniqueOrThrow({ where: { id: stepId } });
  try {
    const result = await applyStep(step, timeZone, now);
    await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "APPLIED", auto: true, resolvedAt: now, undo: result.undo as Prisma.InputJsonValue, payload: result.payload as Prisma.InputJsonValue, title: result.message.slice(0, 200) } });
    return result.message;
  } catch (error) {
    await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "PROPOSED" } });
    throw error;
  }
}

/** The user's Apply, Skip or Undo on one fix. */
export async function actOnStep(userId: string, stepId: string, action: "apply" | "skip" | "undo", timeZone: string) {
  const step = await prisma.autopilotStep.findFirst({ where: { id: stepId, userId } });
  if (!step) throw new AutopilotError("That suggestion is gone.", 404);
  const now = new Date();
  if (action === "skip") {
    if (step.status !== "PROPOSED") throw new AutopilotError("That suggestion is out of date.", 409);
    await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "SKIPPED", resolvedAt: now } });
    return { message: "Skipped. Autopilot will leave it for a few days." };
  }
  if (action === "undo") {
    if (step.status !== "APPLIED" || !step.undo) throw new AutopilotError("There is nothing to undo.", 409);
    await undoChange(userId, step.undo);
    await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "UNDONE", resolvedAt: now } });
    return { message: "Undone." };
  }
  if (step.status !== "PROPOSED") throw new AutopilotError("That suggestion is out of date.", 409);
  // Claim it first so two taps don't apply it twice.
  const claimed = await prisma.autopilotStep.updateMany({ where: { id: step.id, status: "PROPOSED" }, data: { status: "APPLYING" } });
  if (!claimed.count) throw new AutopilotError("That suggestion is out of date.", 409);
  try {
    const result = await applyStep(step, timeZone, now);
    await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "APPLIED", resolvedAt: now, undo: result.undo as Prisma.InputJsonValue, payload: result.payload as Prisma.InputJsonValue } });
    return { message: result.message };
  } catch (error) {
    await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "PROPOSED" } });
    throw error;
  }
}

// ---------------------------------------------------------------------------
// One run

export type AutopilotRunData = { applied: string[]; proposed: string[]; preparing: string[]; recoveries: Array<{ goal: string; risk: string }>; counts: Record<GoalStatus, number>; timeZone: string };

const OPEN_STATUSES = ["PROPOSED", "PREPARING", "DRAFTING"];

export async function runAutopilot(userId: string, timeZone: string, now = new Date()) {
  const settings = await getSettings(userId);
  await checkOutcomes(userId, now).catch((error) => console.error("[autopilot] outcome check failed:", error instanceof Error ? error.message : error));
  const learning = await learn(userId, now, settings);
  if (learning.demoted.length !== settings.demoted.length) {
    for (const kind of learning.demoted) settings.auto[kind] = false;
    settings.demoted = learning.demoted;
    await prisma.user.update({ where: { id: userId }, data: { autopilotSettings: settings as unknown as Prisma.InputJsonValue } });
  }

  const { candidates, health, activeKeys } = await planFixes(userId, timeZone, now, learning, settings);
  // Yesterday's open suggestions are replaced by today's. A recovery plan stays until the person
  // replies or the user stops waiting (or turns recovery off).
  // Drafts written for the user (a reply, an email to someone) wait a week for them.
  await prisma.autopilotStep.updateMany({ where: { userId, status: "PROPOSED", recoveryKey: null, kind: { notIn: [...PREPARED_KINDS] } }, data: { status: "EXPIRED", resolvedAt: now } });
  await prisma.autopilotStep.updateMany({ where: { userId, status: "PROPOSED", kind: { in: [...PREPARED_KINDS] }, createdAt: { lt: new Date(now.getTime() - 7 * DAY_MS) } }, data: { status: "EXPIRED", resolvedAt: now } });
  await prisma.autopilotStep.updateMany({
    where: { userId, status: { in: OPEN_STATUSES }, AND: [{ recoveryKey: { not: null } }, settings.recovery ? { recoveryKey: { notIn: [...activeKeys] } } : {}] },
    data: { status: "EXPIRED", resolvedAt: now },
  });

  const applied: string[] = [];
  const proposed: string[] = [];
  const preparing: string[] = [];
  const recoveries: AutopilotRunData["recoveries"] = [];
  for (const candidate of candidates) {
    const permission = PERMISSION_OF[candidate.kind];
    const preparingStep = candidate.status === "PREPARING";
    const allowed = !preparingStep && candidate.kind !== "nudge" && permission !== undefined && settings.auto[permission] && applied.length < MAX_AUTO_PER_RUN;
    const step = await prisma.autopilotStep.create({
      data: {
        userId, projectId: candidate.projectId, goalId: candidate.goalId, kind: candidate.kind, problem: candidate.problem.slice(0, 200), title: candidate.title.slice(0, 200),
        detail: candidate.detail?.slice(0, 600) ?? null, payload: candidate.payload as Prisma.InputJsonValue, status: preparingStep ? "PREPARING" : "PROPOSED", recoveryKey: candidate.recoveryKey ?? null,
      },
    });
    if (candidate.payload.lead === true && typeof candidate.payload.risk === "string") recoveries.push({ goal: String(candidate.payload.goalTitle ?? ""), risk: candidate.payload.risk });
    if (preparingStep) {
      preparing.push(candidate.title);
      continue;
    }
    if (!allowed) {
      proposed.push(candidate.title);
      continue;
    }
    try {
      const result = await applyStep(step, timeZone, now);
      await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "APPLIED", auto: true, resolvedAt: now, undo: result.undo as Prisma.InputJsonValue, payload: result.payload as Prisma.InputJsonValue, title: result.message.slice(0, 200) } });
      applied.push(result.message);
    } catch {
      proposed.push(candidate.title);
    }
  }

  const counts: Record<GoalStatus, number> = { on_track: 0, at_risk: 0, blocked: 0, stalled: 0 };
  for (const item of health) counts[item.status]++;
  const needAttention = health.length - counts.on_track;
  const title = needAttention ? `Autopilot: ${needAttention} goal${needAttention === 1 ? " needs" : "s need"} a push` : "Autopilot: every goal is moving";
  const lines = [
    `${counts.on_track} of ${health.length} goal${health.length === 1 ? " is" : "s are"} on track.`,
    recoveries.length ? `**At risk, and being rescued**\n${recoveries.map((item) => `- **${item.goal}**: ${item.risk}`).join("\n")}` : "",
    applied.length ? `**Done for you**\n${applied.map((item) => `- ${item}`).join("\n")}` : "",
    preparing.length ? `**Working on it in the background**\n${preparing.map((item) => `- ${item}`).join("\n")}` : "",
    proposed.length ? `**Needs your OK**\n${proposed.map((item) => `- ${item}`).join("\n")}` : "",
  ].filter(Boolean);
  const data: AutopilotRunData = { applied, proposed, preparing, recoveries, counts, timeZone };
  return { status: (health.length && (applied.length || proposed.length || preparing.length) ? "READY" : "SKIPPED") as "READY" | "SKIPPED", title, body: lines.join("\n\n"), data };
}

// ---------------------------------------------------------------------------
// What the card shows

export async function autopilotView(userId: string, timeZone: string, now = new Date()) {
  const settings = await getSettings(userId);
  const [health, learning, steps, instruction] = await Promise.all([
    goalHealth(userId, timeZone, now),
    learn(userId, now, settings),
    prisma.autopilotStep.findMany({
      where: { userId, OR: [{ status: "PROPOSED" }, { status: "APPLIED", resolvedAt: { gte: new Date(now.getTime() - 3 * DAY_MS) } }] },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.scheduledInstruction.findFirst({ where: { userId, kind: "autopilot", deletedAt: null }, select: { id: true, enabled: true, lastRunAt: true, nextRunAt: true } }),
  ]);
  const goalIds = new Set(health.map((goal) => goal.id));
  return {
    goals: health.map(({ missed: _missed, followUp: _followUp, waitingOn: _waitingOn, ...goal }) => goal),
    proposed: steps.filter((step) => step.status === "PROPOSED" && goalIds.has(step.goalId)).map(stepForClient),
    applied: steps.filter((step) => step.status === "APPLIED").map(stepForClient),
    notes: learningNotes(learning),
    settings,
    instruction: instruction ? { id: instruction.id, enabled: instruction.enabled, lastRunAt: instruction.lastRunAt?.toISOString() ?? null, nextRunAt: instruction.enabled ? instruction.nextRunAt?.toISOString() ?? null : null } : null,
  };
}

function stepForClient(step: { id: string; goalId: string; kind: string; problem: string; title: string; detail: string | null; status: string; auto: boolean; undo: Prisma.JsonValue | null; payload: Prisma.JsonValue; resolvedAt: Date | null }) {
  const payload = (step.payload ?? {}) as Record<string, unknown>;
  return {
    id: step.id,
    goalId: step.goalId,
    kind: step.kind,
    problem: step.problem,
    title: step.title,
    detail: step.detail,
    status: step.status,
    auto: step.auto,
    canUndo: step.status === "APPLIED" && Boolean(step.undo),
    followUpId: typeof payload.followUpId === "string" ? payload.followUpId : null,
    resolvedAt: step.resolvedAt?.toISOString() ?? null,
  };
}
