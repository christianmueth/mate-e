import { prisma } from "@/lib/db";
import { callLLMResult } from "@/lib/aiClient";
import { findFreeSlots } from "@/lib/assistant/tools";
import { formatLocal, localDay, zonedTimeToUtc } from "@/lib/assistant/time";
import { occurrencesOf } from "@/lib/goalProgress";

/**
 * The daily briefing (build guide, Feature 3): pick the day's top three tasks with plain
 * code, place them in today's free time, and use the model only to write the words.
 */

export type ScorableTask = {
  id: string;
  status: string;
  priority: number;
  dueAt: Date | null;
  hasOverdueFollowUp: boolean;
  /** Someone replied about it (Gmail) and it's back with the user. */
  hasReply?: boolean;
};

/** overdue +5, due today +4, due within 3 days +2, priority 1 +2, overdue follow-up +3, reply in +3, in progress +1. */
export function scoreTask(task: ScorableTask, now: Date, endOfToday: Date) {
  let score = 0;
  const reasons: string[] = [];
  if (task.dueAt) {
    if (task.dueAt < now) {
      score += 5;
      reasons.push("overdue");
    } else if (task.dueAt <= endOfToday) {
      score += 4;
      reasons.push("due today");
    } else if (task.dueAt.getTime() - now.getTime() <= 3 * 86_400_000) {
      score += 2;
      reasons.push("due soon");
    }
  }
  if (task.priority === 1) {
    score += 2;
    reasons.push("high priority");
  }
  if (task.hasOverdueFollowUp) {
    score += 3;
    reasons.push("follow-up due");
  }
  if (task.hasReply) {
    score += 3;
    reasons.push("they replied");
  }
  if (task.status === "DOING") {
    score += 1;
    reasons.push("in progress");
  }
  return { score, reasons };
}

export type BriefingItem = {
  taskId: string;
  title: string;
  projectId: string;
  projectTitle: string;
  reasons: string[];
  dueAt: string | null;
  slotStart: string | null;
  slotEnd: string | null;
};

export type BriefingData = {
  items: BriefingItem[];
  followUps: Array<{ id: string; contactName: string; taskId: string; taskTitle: string; waitUntil: string }>;
  events: Array<{ title: string; startsAt: string; endsAt: string }>;
  deadlines: Array<{ taskId: string; title: string; dueAt: string }>;
  /** Missed or unchecked events of open goals with nothing booked next, and a new time for each. */
  reschedules?: RescheduleItem[];
  /** Email at a glance (Gmail follow-ups): replies to deal with, who's still to answer, what goes out today. */
  email?: EmailBriefing;
  timeZone: string;
};

export type EmailBriefing = {
  replies: Array<{ id: string; contactName: string; taskTitle: string; kind: string | null; note: string | null }>;
  overdue: number;
  awaiting: number;
  scheduledToday: number;
};

export type RescheduleItem = {
  eventId: string;
  date: string;
  title: string;
  goalId: string;
  goalTitle: string;
  missed: boolean;
  slotStart: string;
  slotEnd: string;
};

export type BriefingResult =
  | { status: "READY"; title: string; body: string; data: BriefingData }
  | { status: "SKIPPED"; title: string; body: string; data: BriefingData };

const MAX_ITEMS = 3;

function endOfLocalDay(now: Date, timeZone: string) {
  const day = localDay(now, timeZone);
  return new Date(zonedTimeToUtc(day.year, day.month, day.day, 23, 59, timeZone).getTime() + 59_999);
}

export async function buildBriefing(userId: string, timeZone: string, now = new Date()): Promise<BriefingResult> {
  const endOfToday = endOfLocalDay(now, timeZone);
  const today = localDay(now, timeZone);
  const startOfToday = zonedTimeToUtc(today.year, today.month, today.day, 0, 0, timeZone);
  const [tasks, followUps, events, replies, awaiting, scheduledToday] = await Promise.all([
    prisma.planTask.findMany({
      where: { userId, deletedAt: null, parentId: null, status: { not: "DONE" }, project: { deletedAt: null, status: { in: ["ACTIVE"] } } },
      select: {
        id: true, title: true, status: true, priority: true, dueAt: true, estimateMinutes: true, position: true,
        projectId: true, project: { select: { title: true } },
        dependsOn: { select: { status: true, deletedAt: true } },
      },
      take: 500,
    }),
    prisma.followUp.findMany({
      where: { userId, deletedAt: null, status: { in: ["WAITING", "DUE"] }, waitUntil: { lte: now }, task: { deletedAt: null } },
      orderBy: { waitUntil: "asc" },
      take: 10,
      select: { id: true, contactName: true, waitUntil: true, taskId: true, task: { select: { title: true } } },
    }),
    prisma.calendarEvent.findMany({
      where: { userId, deletedAt: null, startsAt: { gte: startOfToday, lte: endOfToday } },
      orderBy: { startsAt: "asc" },
      take: 8,
      select: { title: true, startsAt: true, endsAt: true },
    }),
    prisma.followUp.findMany({
      where: { userId, deletedAt: null, status: "REPLIED", replySource: "gmail", replySeenAt: null, repliedAt: { gte: new Date(now.getTime() - 3 * 86_400_000) }, task: { deletedAt: null } },
      orderBy: { repliedAt: "desc" },
      take: 5,
      select: { id: true, contactName: true, taskId: true, replyKind: true, replyNote: true, task: { select: { title: true } } },
    }),
    prisma.followUp.count({ where: { userId, deletedAt: null, status: { in: ["WAITING", "DUE"] }, waitUntil: { gt: now }, task: { deletedAt: null } } }),
    prisma.outgoingEmail.count({ where: { userId, status: "scheduled", sendAt: { lte: endOfToday } } }),
  ]);

  const followUpTaskIds = new Set(followUps.map((item) => item.taskId));
  const replyTaskIds = new Set(replies.map((item) => item.taskId));
  // A task waiting on an unfinished one is held out of the briefing.
  const ready = tasks.filter((task) => !task.dependsOn || task.dependsOn.status === "DONE" || task.dependsOn.deletedAt);
  const ranked = ready
    .map((task) => ({ task, ...scoreTask({ ...task, hasOverdueFollowUp: followUpTaskIds.has(task.id), hasReply: replyTaskIds.has(task.id) }, now, endOfToday) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score
      || (a.task.dueAt?.getTime() ?? Infinity) - (b.task.dueAt?.getTime() ?? Infinity)
      || a.task.priority - b.task.priority
      || a.task.position - b.task.position);
  const top = ranked.slice(0, MAX_ITEMS);

  // Place each pick in today's free time, without overlapping each other.
  const taken: Array<{ start: Date; end: Date }> = [];
  const ctx = { userId, projectId: "", projectTitle: "", timeZone, email: null };
  const items: BriefingItem[] = [];
  for (const entry of top) {
    const minutes = Math.min(120, Math.max(30, entry.task.estimateMinutes ?? 45));
    let slot: { start: Date; end: Date } | null = null;
    if (now < endOfToday) {
      const slots = await findFreeSlots(ctx, { from: now, to: endOfToday, durationMinutes: minutes, count: 1, extraBusy: taken }).catch(() => []);
      slot = slots[0] ?? null;
      if (slot) taken.push(slot);
    }
    items.push({
      taskId: entry.task.id,
      title: entry.task.title,
      projectId: entry.task.projectId,
      projectTitle: entry.task.project.title,
      reasons: entry.reasons,
      dueAt: entry.task.dueAt?.toISOString() ?? null,
      slotStart: slot?.start.toISOString() ?? null,
      slotEnd: slot?.end.toISOString() ?? null,
    });
  }

  const pickedIds = new Set(items.map((item) => item.taskId));
  const deadlines = ready
    .filter((task) => task.dueAt && task.dueAt > endOfToday && task.dueAt.getTime() - now.getTime() <= 7 * 86_400_000 && !pickedIds.has(task.id))
    .sort((a, b) => a.dueAt!.getTime() - b.dueAt!.getTime())
    .slice(0, 3)
    .map((task) => ({ taskId: task.id, title: task.title, dueAt: task.dueAt!.toISOString() }));

  const reschedules = await findReschedules(userId, timeZone, ready, now, taken);

  const data: BriefingData = {
    items,
    followUps: followUps.map((item) => ({ id: item.id, contactName: item.contactName, taskId: item.taskId, taskTitle: item.task.title, waitUntil: item.waitUntil.toISOString() })),
    events: events.map((event) => ({ title: event.title, startsAt: event.startsAt.toISOString(), endsAt: event.endsAt.toISOString() })),
    deadlines,
    reschedules,
    timeZone,
  };
  if (replies.length || followUps.length || scheduledToday) {
    data.email = {
      replies: replies.map((item) => ({ id: item.id, contactName: item.contactName, taskTitle: item.task.title, kind: item.replyKind, note: item.replyNote })),
      overdue: followUps.length,
      awaiting,
      scheduledToday,
    };
  }

  const dayLabel = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric" }).format(now);
  const title = `Your plan for ${dayLabel}`;
  if (!items.length && !data.followUps.length && !data.events.length && !reschedules.length && !data.email?.replies.length) {
    return { status: "SKIPPED", title, body: "Nothing is due today.", data };
  }

  const body = (await writeBriefing(userId, data, now)) ?? fallbackBriefing(data);
  return { status: "READY", title, body, data };
}

const WRITER_PROMPT = `You are Mate-E, a warm, practical planning assistant. Write the user's morning briefing from the facts given.
- At most 120 words, plain text, no headings, no markdown, no bullet symbols.
- Open with one short line about the day. Then the top priorities in order, each with its suggested time if one is given and why it matters (overdue, due today...).
- Mention follow-ups to chase, email replies and meetings only if given. Put a reply that asks something of the user near the top. If missed events are given, mention them in one short, kind sentence with the new time offered. Mention upcoming deadlines in one short sentence if given.
- Use only the facts given. Never invent tasks, times or people. Use 12-hour times like "9:30 AM".
Return JSON: {"briefing": "..."}`;

function localTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

function localDate(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
}

async function writeBriefing(userId: string, data: BriefingData, now: Date) {
  const tz = data.timeZone;
  const facts = [
    `Now: ${formatLocal(now, tz).replace("T", " ")}`,
    data.items.length
      ? `Top priorities:\n${data.items.map((item, index) => `${index + 1}. ${item.title} [${item.projectTitle}] — ${item.reasons.join(", ")}${item.slotStart ? `; suggested time ${localTime(item.slotStart, tz)}–${localTime(item.slotEnd!, tz)}` : "; no free time left today"}`).join("\n")}`
      : "Top priorities: none due",
    data.followUps.length ? `Follow-ups to chase: ${data.followUps.map((item) => `${item.contactName} about "${item.taskTitle}"`).join("; ")}` : "",
    data.email?.replies.length ? `Email replies (from Gmail): ${data.email.replies.map((item) => `${item.contactName} about "${item.taskTitle}"${item.kind === "action" ? ` asked the user to: ${item.note ?? "reply"}` : item.note ? ` (${item.note})` : ""}`).join("; ")}` : "",
    data.email && (data.email.awaiting || data.email.scheduledToday) ? `Email: ${data.email.awaiting} still to answer you${data.email.scheduledToday ? `; ${data.email.scheduledToday} of the user's emails scheduled to send today` : ""}` : "",
    data.events.length ? `Meetings today: ${data.events.map((event) => `${event.title} at ${localTime(event.startsAt, tz)}`).join("; ")}` : "",
    data.reschedules?.length ? `Missed, with a new time offered: ${data.reschedules.map((item) => `${item.title} for "${item.goalTitle}" → ${localDate(item.slotStart, tz)} ${localTime(item.slotStart, tz)}`).join("; ")}` : "",
    data.deadlines.length ? `Coming up this week: ${data.deadlines.map((item) => `${item.title} (${localDate(item.dueAt, tz)})`).join("; ")}` : "",
  ].filter(Boolean).join("\n");

  const result = await callLLMResult(
    [{ role: "system", content: WRITER_PROMPT }, { role: "user", content: facts }],
    350,
    0.5,
    { responseFormat: { type: "json_object" }, timeoutMs: 30_000, run: { feature: "briefing", trigger: "schedule", userId } }
  );
  if (!result.ok) return null;
  try {
    const parsed = JSON.parse(result.content) as { briefing?: unknown };
    const text = typeof parsed.briefing === "string" ? parsed.briefing.replace(/\*\*/g, "").trim() : "";
    return text ? text.slice(0, 1200) : null;
  } catch {
    return null;
  }
}

function fallbackBriefing(data: BriefingData) {
  const tz = data.timeZone;
  const lines = ["Here's your day."];
  data.items.forEach((item, index) => {
    lines.push(`${index + 1}. ${item.title}${item.slotStart ? ` at ${localTime(item.slotStart, tz)}` : ""} (${item.reasons.join(", ")}).`);
  });
  if (data.email?.replies.length) lines.push(`Replies: ${data.email.replies.map((item) => (item.kind === "action" && item.note ? `${item.contactName} asked you to ${item.note.charAt(0).toLowerCase()}${item.note.slice(1)}` : `${item.contactName} replied`)).join("; ")}.`);
  if (data.followUps.length) lines.push(`Follow up with ${data.followUps.map((item) => item.contactName).join(", ")}.`);
  if (data.reschedules?.length) lines.push(`Missed: ${data.reschedules.map((item) => `${item.title} (move it to ${localDate(item.slotStart, tz)} ${localTime(item.slotStart, tz)}?)`).join(", ")}.`);
  if (data.events.length) lines.push(`Meetings: ${data.events.map((event) => `${event.title} at ${localTime(event.startsAt, tz)}`).join(", ")}.`);
  return lines.join(" ");
}

const RESCHEDULE_LOOKBACK_DAYS = 3;
const MAX_RESCHEDULES = 2;

/**
 * Rescheduling (build guide, Feature 4): an event for an open goal that ended in the last
 * few days without being done, when the goal has nothing booked next, gets the next free
 * time of the same length (before the goal's target date). The user moves it in one click.
 */
export async function findReschedules(
  userId: string,
  timeZone: string,
  goals: Array<{ id: string; title: string; dueAt: Date | null }>,
  now: Date,
  taken: Array<{ start: Date; end: Date }> = []
): Promise<RescheduleItem[]> {
  if (!goals.length) return [];
  const byId = new Map(goals.map((goal) => [goal.id, goal]));
  const since = new Date(now.getTime() - RESCHEDULE_LOOKBACK_DAYS * 86_400_000);
  const events = await prisma.calendarEvent.findMany({
    where: { userId, deletedAt: null, allDay: false, taskId: { in: [...byId.keys()] }, OR: [{ endsAt: { gt: since } }, { recurrence: { not: "NONE" } }] },
    select: { id: true, title: true, taskId: true, startsAt: true, endsAt: true, timezone: true, recurrence: true, recurrenceUntil: true, outcomes: true },
    take: 500,
  });
  // Goals with something still ahead (a one-off later, or a repeating event that goes on) need no help.
  const ahead = new Set(events
    .filter((event) => event.endsAt > now || (event.recurrence !== "NONE" && (!event.recurrenceUntil || event.recurrenceUntil > now)))
    .map((event) => event.taskId!));
  const candidates = events
    .filter((event) => event.recurrence === "NONE" && !ahead.has(event.taskId!) && event.endsAt <= now && event.endsAt > since)
    .map((event) => ({ event, occurrence: occurrencesOf(event, now)[0] }))
    .filter((entry) => entry.occurrence && entry.occurrence.outcome !== "done")
    .sort((a, b) => b.event.endsAt.getTime() - a.event.endsAt.getTime());

  const ctx = { userId, projectId: "", projectTitle: "", timeZone, email: null };
  const result: RescheduleItem[] = [];
  const seenGoals = new Set<string>();
  for (const { event, occurrence } of candidates) {
    if (result.length >= MAX_RESCHEDULES) break;
    if (seenGoals.has(event.taskId!)) continue;
    seenGoals.add(event.taskId!);
    const goal = byId.get(event.taskId!)!;
    const limit = goal.dueAt && goal.dueAt > now ? goal.dueAt : new Date(now.getTime() + 7 * 86_400_000);
    const minutes = Math.max(15, Math.round((event.endsAt.getTime() - event.startsAt.getTime()) / 60_000));
    const [slot] = await findFreeSlots(ctx, { from: now, to: limit, durationMinutes: minutes, count: 1, extraBusy: taken }).catch(() => []);
    if (!slot) continue;
    taken.push(slot);
    result.push({
      eventId: event.id,
      date: occurrence.date,
      title: event.title,
      goalId: goal.id,
      goalTitle: goal.title,
      missed: occurrence.outcome === "missed",
      slotStart: slot.start.toISOString(),
      slotEnd: slot.end.toISOString(),
    });
  }
  return result;
}
