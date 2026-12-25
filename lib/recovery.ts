import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { callLLMResult } from "@/lib/aiClient";
import type { ToolContext } from "@/lib/assistant/tools";
import { localDay, zonedTimeToUtc } from "@/lib/assistant/time";
import { isDaytime } from "@/lib/schedule";
import type { GoalEvent } from "@/lib/goalProgress";
import {
  autoApplyStep, getSettings, pickSlot, shortDate, slotLabel, wakeAutopilot,
  type AutopilotSettings, type Candidate, type FollowUpRow, type GoalRow, type Learning, type StepKind,
} from "@/lib/autopilot";

/**
 * Project recovery: a goal that can't move until someone replies (the client hasn't sent what the
 * deliverable needs, and it's due Friday). Without the user opening Mate-E, Autopilot:
 *   1. spots the missing reply (a follow-up past its date, or still open close to the goal's date);
 *   2. drafts the follow-up in the background (the work queue below), and sends it only if the
 *      user allowed follow-ups to go out on their own;
 *   3. finds work that can go ahead without the reply: an open step of the goal that doesn't wait
 *      on it gets the time already booked, or new time, or Autopilot suggests such steps;
 *   4. moves sessions that need the reply to after it is expected;
 *   5. says plainly what the wait does to the deadline, offers a later date when the reply would
 *      come too late, notes the blocker in project memory, and emails the user an alert;
 *   6. when the reply comes (Gmail, or the user says so), closes the plan, books time to pick the
 *      goal back up and runs Autopilot again.
 * Calendar and date changes follow the user's Autopilot permissions; everything else waits in the
 * approval inbox.
 */

const DAY_MS = 86_400_000;
/** With no date from them, a reply after a nudge is expected within this many working days. */
const REPLY_WORKDAYS = 2;
const OPEN = ["PROPOSED", "PREPARING", "DRAFTING"];
const memoryRef = (followUpId: string) => `autopilot:recovery:${followUpId}`;

// ---------------------------------------------------------------------------
// Dates

function isWeekend(date: Date, timeZone: string) {
  const weekday = localDay(date, timeZone).weekday;
  return weekday === 0 || weekday === 6;
}

/** `days` working days after `from`, at the same time of day. */
export function addWorkdays(from: Date, days: number, timeZone: string) {
  let date = new Date(from);
  let left = days;
  while (left > 0) {
    date = new Date(date.getTime() + DAY_MS);
    if (!isWeekend(date, timeZone)) left--;
  }
  return date;
}

/** Working days after `from`'s day, up to and including `to`'s day. */
export function workdaysBetween(from: Date, to: Date, timeZone: string) {
  let count = 0;
  const key = (date: Date) => {
    const day = localDay(date, timeZone);
    return day.year * 10_000 + day.month * 100 + day.day;
  };
  const last = key(to);
  for (let date = new Date(from.getTime() + DAY_MS); key(date) <= last && count < 400; date = new Date(date.getTime() + DAY_MS)) {
    if (!isWeekend(date, timeZone)) count++;
  }
  return count;
}

/** When their reply can be expected: the date they gave, the end of the wait, or a couple of working days from now. */
export function expectedReply(followUp: Pick<FollowUpRow, "status" | "waitUntil" | "expectedBy">, now: Date, timeZone: string) {
  if (followUp.expectedBy && followUp.expectedBy > now) return followUp.expectedBy;
  if (followUp.status === "WAITING" && followUp.waitUntil > now) return followUp.waitUntil;
  return addWorkdays(now, REPLY_WORKDAYS, timeZone);
}

export type RiskLevel = "late" | "tight" | "ok" | "open";

/** What the wait does to the goal's date, in one plain sentence. */
export function deadlineRisk(dueAt: Date | null, name: string, expected: Date, now: Date, timeZone: string): { level: RiskLevel; text: string } {
  if (!dueAt) return { level: "open", text: `There's no deadline, but it can't be finished until ${name} replies.` };
  const due = shortDate(dueAt, timeZone);
  if (dueAt <= now) return { level: "late", text: `It was due ${due} and is still waiting on ${name}.` };
  if (expected >= dueAt) return { level: "late", text: `It's due ${due}. If ${name} replies when expected (${shortDate(expected, timeZone)}), that's too late for the deadline.` };
  const days = workdaysBetween(expected, dueAt, timeZone);
  if (days <= 1) return { level: "tight", text: `It's due ${due}. If ${name} replies by ${shortDate(expected, timeZone)}, that leaves ${days === 1 ? "one working day" : "less than a working day"} to finish.` };
  return { level: "ok", text: `It's due ${due}. If ${name} replies by ${shortDate(expected, timeZone)}, there are ${days} working days left to finish.` };
}

// ---------------------------------------------------------------------------
// Planning (called from Autopilot's run)

export type RecoveryInput = {
  userId: string;
  timeZone: string;
  now: Date;
  goal: GoalRow;
  followUp: FollowUpRow;
  /** The goal's sessions (its own and its steps'). */
  events: GoalEvent[];
  learning: Learning;
  taken: Array<{ start: Date; end: Date }>;
  held: (goalId: string, kind: StepKind) => boolean;
  settings: AutopilotSettings;
};

/** The goal's open steps that don't wait on this reply. */
export function independentSteps(goal: Pick<GoalRow, "id" | "subtasks">, blockedTaskId: string) {
  return goal.subtasks.filter((sub) => sub.status !== "DONE" && sub.status !== "WAITING" && sub.id !== blockedTaskId && sub.dependsOnId !== blockedTaskId);
}

/** One-off sessions before the reply is expected that are for the blocked work itself. */
export function sessionsNeedingReply(events: GoalEvent[], blockedTaskId: string, expected: Date, now: Date) {
  return events
    .filter((event) => !event.allDay && event.recurrence === "NONE" && event.taskId === blockedTaskId && event.startsAt > now && event.startsAt < expected)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

export async function planRecovery(input: RecoveryInput): Promise<Candidate[]> {
  const { userId, timeZone, now, goal, followUp, events, learning, taken, held, settings } = input;
  const name = followUp.contactName;
  const key = followUp.id;
  const expected = expectedReply(followUp, now, timeZone);
  const risk = deadlineRisk(goal.dueAt, name, expected, now, timeZone);
  const blockedTitle = followUp.taskId === goal.id ? goal.title : goal.subtasks.find((sub) => sub.id === followUp.taskId)?.title ?? goal.title;

  // What this plan already holds: since the last time the user contacted them, at most three days back.
  const since = new Date(Math.max(followUp.lastContactAt?.getTime() ?? 0, now.getTime() - 3 * DAY_MS));
  const existing = await prisma.autopilotStep.findMany({ where: { userId, recoveryKey: key, createdAt: { gte: since } }, select: { kind: true, status: true } });
  const has = (kind: StepKind) => existing.some((step) => step.kind === kind && step.status !== "EXPIRED");
  const isNew = !existing.some((step) => step.status !== "EXPIRED");

  const ctx: ToolContext = { userId, projectId: goal.project.id, projectTitle: goal.project.title, timeZone, email: null };
  const shared = { recoveryKey: key, risk: risk.text, riskLevel: risk.level, goalTitle: goal.title, contactName: name, expected: expected.toISOString() };
  const base = { goalId: goal.id, projectId: goal.project.id, problem: `Waiting on ${name}`, recoveryKey: key };
  const plan: Candidate[] = [];

  // 1. The follow-up, drafted in the background once the wait is over.
  if (followUp.status === "DUE" && !has("nudge") && !held(goal.id, "nudge")) {
    plan.push({
      ...base, kind: "nudge", status: "PREPARING",
      title: `Follow up with ${name}`,
      detail: "Mate-E is writing the follow-up now.",
      payload: { ...shared, followUpId: key, prepare: "draft", contactEmail: followUp.contactEmail, channel: followUp.channel },
    });
  }

  // 2 and 3. Keep the work moving without the reply, and move what needs it.
  const others = independentSteps(goal, followUp.taskId);
  const needing = sessionsNeedingReply(events, followUp.taskId, expected, now);
  if (needing.length && others.length) {
    if (!has("repurpose") && !held(goal.id, "repurpose")) {
      const session = needing[0];
      plan.push({
        ...base, kind: "repurpose",
        title: `Use ${slotLabel(session.startsAt, session.endsAt, timeZone)} for \u201c${others[0].title}\u201d`,
        detail: `That session needs ${name}'s reply. This step doesn't, so the time isn't lost.`,
        payload: { ...shared, eventId: session.id, taskId: others[0].id },
      });
    }
  } else if (needing.length) {
    const session = needing[0];
    if (!has("postpone") && !held(goal.id, "postpone")) {
      const minutes = Math.max(15, Math.round((session.endsAt.getTime() - session.startsAt.getTime()) / 60_000));
      const limit = goal.dueAt && goal.dueAt > expected ? goal.dueAt : new Date(expected.getTime() + 7 * DAY_MS);
      const picked = await pickSlot(ctx, minutes, limit, learning, taken, now, expected);
      if (picked) {
        taken.push(picked.slot);
        plan.push({
          ...base, kind: "postpone",
          title: `Move \u201c${session.title}\u201d to ${slotLabel(picked.slot.start, picked.slot.end, timeZone)}`,
          detail: `It needs ${name}'s reply, expected by ${shortDate(expected, timeZone)}.`,
          payload: { ...shared, eventId: session.id, slotStart: picked.slot.start.toISOString(), slotEnd: picked.slot.end.toISOString(), after: expected.toISOString() },
        });
      }
    }
    if (!has("next_steps") && !held(goal.id, "next_steps")) {
      plan.push({ ...base, kind: "next_steps", status: "PREPARING", title: `Find work that doesn't need ${name}`, detail: "Mate-E is looking for steps that can go ahead now.", payload: { ...shared, prepare: "steps", blockedTitle } });
    }
  } else if (others.length) {
    if (!has("book_time") && !held(goal.id, "book_time")) {
      const limit = goal.dueAt && goal.dueAt > now ? goal.dueAt : new Date(now.getTime() + 7 * DAY_MS);
      const picked = await pickSlot(ctx, Math.min(120, Math.max(30, goal.estimateMinutes ?? 60)), limit, learning, taken, now);
      if (picked) {
        taken.push(picked.slot);
        plan.push({
          ...base, kind: "book_time",
          title: `Book ${slotLabel(picked.slot.start, picked.slot.end, timeZone)} for \u201c${others[0].title}\u201d`,
          detail: `It doesn't need ${name}'s reply, so it can go ahead now.`,
          payload: { ...shared, slotStart: picked.slot.start.toISOString(), slotEnd: picked.slot.end.toISOString(), title: others[0].title, taskId: others[0].id },
        });
      }
    }
  } else if (!has("next_steps") && !held(goal.id, "next_steps")) {
    plan.push({ ...base, kind: "next_steps", status: "PREPARING", title: `Find work that doesn't need ${name}`, detail: "Mate-E is looking for steps that can go ahead now.", payload: { ...shared, prepare: "steps", blockedTitle } });
  }

  // 4. A date the user can keep, when the reply would come too late.
  if (risk.level === "late" && goal.dueAt && !has("new_date") && !held(goal.id, "new_date")) {
    const day = localDay(addWorkdays(expected, 2, timeZone), timeZone);
    const keep = localDay(goal.dueAt, timeZone).minutes;
    const date = zonedTimeToUtc(day.year, day.month, day.day, Math.floor(keep / 60), keep % 60, timeZone);
    plan.push({
      ...base, kind: "new_date",
      title: `Move the target to ${shortDate(date, timeZone)}`,
      detail: `Two working days after ${name}'s reply is expected. Check it with whoever is waiting on this first.`,
      payload: { ...shared, dueAt: date.toISOString() },
    });
  }

  if (!plan.length) return [];
  // The first step carries the plan's header and, for a new plan, the alert still to send.
  plan[0].payload = { ...plan[0].payload, lead: true, alertPending: isNew && settings.alerts };
  if (isNew) await rememberBlocker(userId, goal, followUp, blockedTitle, timeZone).catch(() => undefined);
  return plan;
}

/** The blocker goes into project memory, so the assistant knows about it too. */
async function rememberBlocker(userId: string, goal: GoalRow, followUp: FollowUpRow, blockedTitle: string, timeZone: string) {
  const ref = memoryRef(followUp.id);
  const saved = await prisma.projectMemory.findFirst({ where: { userId, sourceRef: ref, deletedAt: null }, select: { id: true } });
  if (saved) return;
  const content = `Waiting on ${followUp.contactName} for \u201c${blockedTitle}\u201d${goal.dueAt ? `; \u201c${goal.title}\u201d is due ${shortDate(goal.dueAt, timeZone)}` : ""}.`;
  await prisma.projectMemory.create({ data: { userId, projectId: goal.project.id, kind: "blocker", content: content.slice(0, 280), sourceRef: ref } });
}

// ---------------------------------------------------------------------------
// The work queue: drafts made in the background

const STEPS_PROMPT = `You plan work for a busy professional. A goal is stuck because they are waiting for someone's reply.
Return up to three concrete steps that move the goal forward WITHOUT that reply: preparation, the parts that don't depend on it, or drafting with placeholders for what's missing.
Each step starts with a verb, is doable in one sitting, and is at most 70 characters. Never include following up with the person, and don't repeat steps already listed.
Return JSON: {"steps": ["...", "..."]}`;

async function stepsWithoutReply(userId: string, goalId: string, waitingOn: string, blockedTitle: string) {
  const goal = await prisma.planTask.findFirst({
    where: { id: goalId, userId, deletedAt: null },
    select: { title: true, description: true, project: { select: { title: true, goal: true } }, subtasks: { where: { deletedAt: null }, select: { title: true, status: true } } },
  });
  if (!goal) return [];
  const facts = [
    `Goal: ${goal.title}`,
    goal.description ? `Notes: ${goal.description.slice(0, 400)}` : "",
    `Project: ${goal.project.title}${goal.project.goal ? ` (aim: ${goal.project.goal.slice(0, 200)})` : ""}`,
    `Waiting on: ${waitingOn}, for \u201c${blockedTitle}\u201d`,
    goal.subtasks.length ? `Steps already listed: ${goal.subtasks.slice(0, 12).map((sub) => `${sub.title}${sub.status === "DONE" ? " (done)" : ""}`).join("; ")}` : "No steps listed yet.",
  ].filter(Boolean).join("\n");
  const result = await callLLMResult(
    [{ role: "system", content: STEPS_PROMPT }, { role: "user", content: facts }],
    300,
    0.4,
    { responseFormat: { type: "json_object" }, timeoutMs: 20_000, run: { feature: "autopilot_recovery", trigger: "schedule", userId } }
  );
  if (!result.ok) throw new Error("no steps");
  const parsed = JSON.parse(result.content) as { steps?: unknown };
  const listed = new Set(goal.subtasks.map((sub) => sub.title.toLowerCase()));
  // Chasing them is the follow-up's job, not work that goes ahead without them.
  const chasing = /\b(follow[\s-]?up|nudge|chase|remind|ping|check in)\b/i;
  return (Array.isArray(parsed.steps) ? parsed.steps : [])
    .filter((step): step is string => typeof step === "string")
    .map((step) => step.replace(/^\s*(\d+[.)]|[-*\u2022])\s*/, "").replace(/\s+/g, " ").trim().slice(0, 120))
    .filter((step) => step && !listed.has(step.toLowerCase()) && !chasing.test(step))
    .slice(0, 3);
}

async function zoneOf(userId: string) {
  const instruction = await prisma.scheduledInstruction.findFirst({ where: { userId, kind: "autopilot" }, orderBy: { createdAt: "asc" }, select: { timeZone: true } });
  return instruction?.timeZone || "UTC";
}

type QueueStep = { id: string; userId: string; goalId: string; kind: string; problem: string; payload: Prisma.JsonValue };

/** Draft one queued step: the follow-up email, steps that can go ahead without the reply, or prepared work (a reply, an email to someone, a document). */
async function prepareStep(step: QueueStep, now: Date) {
  const payload = { ...((step.payload ?? {}) as Record<string, unknown>) };
  const finish = (data: Prisma.AutopilotStepUpdateInput) => prisma.autopilotStep.update({ where: { id: step.id }, data: { claimedAt: null, ...data } });

  const { preparePreparedStep, sendIfAllowed } = await import("@/lib/autopilotWork");
  const prepared = await preparePreparedStep({ ...step, payload }, now);
  if (prepared) {
    const saved = await finish(prepared);
    // A reply or an email to someone goes out on its own only if the user allowed that kind.
    if (saved.status === "PROPOSED") await sendIfAllowed(step.userId, step.id);
    return saved;
  }

  if (payload.prepare === "draft") {
    const followUpId = String(payload.followUpId);
    const followUp = await prisma.followUp.findFirst({ where: { id: followUpId, userId: step.userId, deletedAt: null }, select: { status: true, contactName: true, contactEmail: true, channel: true, nudgeCount: true } });
    if (!followUp || (followUp.status !== "DUE" && followUp.status !== "WAITING")) return finish({ status: "EXPIRED", resolvedAt: now });
    const timeZone = await zoneOf(step.userId);
    const { draftFollowUp } = await import("@/lib/followUps");
    const draft = await draftFollowUp(step.userId, followUpId, timeZone);
    const canSend = followUp.channel === "email" && Boolean(followUp.contactEmail);
    const ready: Record<string, unknown> = { ...payload, prepare: null, draft: { subject: draft.subject, message: draft.message, inThread: draft.inThread }, canSend, contactEmail: followUp.contactEmail };

    // Sent on its own only when the user allowed it, it's still overdue, it isn't the firm third
    // nudge, and nothing in it is a [placeholder] for the user to fill in.
    const settings = await getSettings(step.userId);
    const { hasPlaceholder } = await import("@/lib/autopilotWork");
    if (settings.auto.send_nudge && canSend && followUp.status === "DUE" && followUp.nudgeCount < 2 && !hasPlaceholder(`${draft.subject ?? ""}\n${draft.message}`)) {
      try {
        const { composeEmail } = await import("@/lib/outbox");
        await composeEmail(step.userId, { action: "send", followUpId, to: followUp.contactEmail, subject: draft.subject || `Following up`, body: draft.message, checkBackDays: 3 }, now);
        return finish({ status: "APPLIED", auto: true, resolvedAt: now, title: `Sent a follow-up to ${followUp.contactName}`, detail: draft.subject ? `\u201c${draft.subject}\u201d` : null, payload: { ...ready, sent: true } as Prisma.InputJsonValue });
      } catch (error) {
        ready.sendError = error instanceof Error ? error.message.slice(0, 200) : "Couldn't send it.";
      }
    }
    return finish({
      status: "PROPOSED",
      detail: canSend ? "Written and ready. Read it, change anything, and send." : "Written and ready to copy into your message.",
      payload: ready as Prisma.InputJsonValue,
    });
  }

  if (payload.prepare === "steps") {
    const steps = await stepsWithoutReply(step.userId, step.goalId, String(payload.contactName ?? "them"), String(payload.blockedTitle ?? ""));
    if (!steps.length) return finish({ status: "EXPIRED", resolvedAt: now });
    return finish({
      status: "PROPOSED",
      title: `Add ${steps.length} step${steps.length === 1 ? "" : "s"} that don't need ${String(payload.contactName ?? "the reply")}`,
      detail: steps.join(" \u2192 "),
      payload: { ...payload, prepare: null, steps } as Prisma.InputJsonValue,
    });
  }
  return finish({ status: "EXPIRED", resolvedAt: now });
}

/**
 * Work through queued drafts, oldest first, within a time budget (each can take up to about 30
 * seconds), then send recovery alerts whose drafts are ready. `userId` limits it to one user, for
 * a run the user just started.
 */
export async function processRecoveryQueue(budgetMs = 50_000, userId?: string, now = new Date()) {
  const started = Date.now();
  const mine = userId ? { userId } : {};
  // Goals where something happened get their running summary rewritten first: a new need it finds
  // is queued as work, which this same tick can then start.
  const { refreshStaleBriefs } = await import("@/lib/goalBrief");
  await refreshStaleBriefs(userId ? 1 : 3, userId).catch((error) => console.warn("[recovery] summaries failed:", error instanceof Error ? error.message : error));
  // A worker that stopped mid-draft lets go after ten minutes.
  await prisma.autopilotStep.updateMany({ where: { ...mine, status: "DRAFTING", claimedAt: { lt: new Date(now.getTime() - 10 * 60_000) } }, data: { status: "PREPARING", claimedAt: null } });
  const queued = await prisma.autopilotStep.findMany({ where: { ...mine, status: "PREPARING" }, orderBy: { createdAt: "asc" }, take: 20, select: { id: true, userId: true, goalId: true, kind: true, problem: true, payload: true } });
  const summary = { queued: queued.length, prepared: 0, failed: 0, alerts: 0 };
  const { PREPARED_KINDS } = await import("@/lib/autopilot");
  const { PREPARED_STEP_MS } = await import("@/lib/autopilotWork");
  for (const step of queued) {
    const left = budgetMs - (Date.now() - started);
    if (left < 30_000) break;
    // A reply, an email to someone or a document takes two AI calls: start it only with time to finish (the next tick takes it).
    if ((PREPARED_KINDS as readonly string[]).includes(step.kind) && left < PREPARED_STEP_MS) continue;
    const claimed = await prisma.autopilotStep.updateMany({ where: { id: step.id, status: "PREPARING" }, data: { status: "DRAFTING", claimedAt: new Date() } });
    if (!claimed.count) continue;
    // A worker cut off mid-draft never records its failure, so prepared work counts its tries up front.
    if ((PREPARED_KINDS as readonly string[]).includes(step.kind)) {
      const tries = Number(((step.payload ?? {}) as Record<string, unknown>).tries ?? 0) + 1;
      if (tries > 3) {
        await prisma.autopilotStep.update({ where: { id: step.id }, data: { status: "EXPIRED", claimedAt: null, resolvedAt: new Date() } });
        continue;
      }
      step.payload = { ...((step.payload ?? {}) as Record<string, unknown>), tries } as Prisma.JsonValue;
      await prisma.autopilotStep.update({ where: { id: step.id }, data: { payload: step.payload as Prisma.InputJsonValue } });
    }
    try {
      await prepareStep(step, new Date());
      summary.prepared++;
    } catch (error) {
      summary.failed++;
      console.warn("[recovery] prepare failed:", step.id, error instanceof Error ? error.message : error);
      const payload = (step.payload ?? {}) as Record<string, unknown>;
      const attempts = Number(payload.attempts ?? 0) + 1;
      // After three tries: a follow-up falls back to drafting it by hand; suggested steps are dropped.
      const gaveUp = attempts >= 3;
      await prisma.autopilotStep.update({
        where: { id: step.id },
        data: gaveUp
          ? payload.prepare === "draft"
            ? { status: "PROPOSED", claimedAt: null, detail: "Mate-E couldn't write it this time. Draft it from Follow-ups.", payload: { ...payload, attempts, prepare: null, draftFailed: true } as Prisma.InputJsonValue }
            : { status: "EXPIRED", claimedAt: null, resolvedAt: new Date() }
          : { status: "PREPARING", claimedAt: null, payload: { ...payload, attempts } as Prisma.InputJsonValue },
      }).catch(() => undefined);
    }
  }
  summary.alerts = await sendRecoveryAlerts(new Date(), userId).catch((error) => {
    console.warn("[recovery] alerts failed:", error instanceof Error ? error.message : error);
    return 0;
  });
  return summary;
}

// ---------------------------------------------------------------------------
// Alerts: the user hears about it without opening Mate-E

const payloadOf = (value: Prisma.JsonValue) => ((value ?? {}) as Record<string, unknown>);

/** The alert for a new recovery plan, once its drafts are ready and it is daytime for the user. */
export async function sendRecoveryAlerts(now = new Date(), userId?: string) {
  const leads = await prisma.autopilotStep.findMany({
    where: { ...(userId ? { userId } : {}), status: { not: "EXPIRED" }, createdAt: { gte: new Date(now.getTime() - 3 * DAY_MS) }, payload: { path: ["alertPending"], equals: true } },
    take: 20,
  });
  let sent = 0;
  for (const lead of leads) {
    const clear = (extra: Record<string, unknown> = {}) =>
      prisma.autopilotStep.update({ where: { id: lead.id }, data: { payload: { ...payloadOf(lead.payload), alertPending: false, ...extra } as Prisma.InputJsonValue } });
    const siblings = await prisma.autopilotStep.findMany({ where: { userId: lead.userId, recoveryKey: lead.recoveryKey, createdAt: { gte: new Date(lead.createdAt.getTime() - 60_000) } }, orderBy: { createdAt: "asc" } });
    // Wait for the drafts (up to half an hour), so the alert can include them.
    if (siblings.some((step) => step.status === "PREPARING" || step.status === "DRAFTING") && now.getTime() - lead.createdAt.getTime() < 30 * 60_000) continue;
    const instruction = await prisma.scheduledInstruction.findFirst({ where: { userId: lead.userId, kind: "autopilot", deletedAt: null }, include: { user: { select: { clerkUserId: true } } } });
    if (!instruction || !(await getSettings(lead.userId)).alerts) {
      await clear();
      continue;
    }
    if (!isDaytime(now, instruction.timeZone)) continue;

    const info = payloadOf(lead.payload);
    const name = String(info.contactName ?? "them");
    const goalTitle = String(info.goalTitle ?? "A goal");
    const done = siblings.filter((step) => step.status === "APPLIED").map((step) => `- ${step.title}`);
    const nudge = siblings.find((step) => step.kind === "nudge" && step.status === "PROPOSED");
    const draft = nudge ? (payloadOf(nudge.payload).draft as { subject?: string; message?: string } | undefined) : undefined;
    const waiting = siblings.filter((step) => step.status === "PROPOSED" && step.kind !== "nudge").map((step) => `- ${step.title}`);
    const body = [
      String(info.risk ?? `It's waiting on ${name}.`),
      done.length ? `**What Autopilot already did**\n${done.join("\n")}` : "",
      waiting.length ? `**Needs your OK**\n${waiting.join("\n")}` : "",
      draft?.message ? `**Follow-up to ${name}, ready to send**${draft.subject ? `\nSubject: ${draft.subject}` : ""}\n\n${draft.message}` : "",
      "Open the inbox on your Do page to send it or change anything. Nothing goes out without you unless you allowed it.",
    ].filter(Boolean).join("\n\n");
    const run = await prisma.scheduledRun.create({
      data: { userId: lead.userId, instructionId: instruction.id, projectId: lead.projectId, kind: "autopilot", title: `Autopilot: \u201c${goalTitle}\u201d is at risk`.slice(0, 160), body, status: "READY", data: { recovery: true, timeZone: instruction.timeZone } },
      select: { id: true },
    });
    const { emailRunById } = await import("@/lib/scheduledRuns");
    const emailed = await emailRunById(run.id).catch(() => false);
    await clear({ alertedAt: now.toISOString(), alertRunId: run.id, emailed });
    sent++;
  }
  return sent;
}

// ---------------------------------------------------------------------------
// Resuming when they reply

const NO_LEARNING: Learning = { buckets: { morning: { done: 0, total: 0 }, afternoon: { done: 0, total: 0 }, evening: { done: 0, total: 0 } }, best: null, fixes: { kept: 0, checked: 0 }, skipped: new Set(), demoted: [] };

/**
 * They replied (Gmail found it, or the user said so): close the recovery plan, swap the blocker in
 * project memory for what happened, book time to pick the goal back up (on its own if the user
 * allowed booking), and run Autopilot again. No AI calls, so it fits inside the Gmail check.
 * Never throws.
 */
export async function resumeAfterReply(userId: string, followUpId: string, now = new Date()) {
  try {
    // A reply for the user to send back, written in the background (when they allow it).
    const { queueReplyDraft } = await import("@/lib/autopilotWork");
    await queueReplyDraft(userId, followUpId, now);
    // What the goal needs may have changed with their answer.
    const replied = await prisma.followUp.findFirst({ where: { id: followUpId, userId }, select: { taskId: true } });
    const { markGoalChanged } = await import("@/lib/goalBrief");
    await markGoalChanged(userId, replied?.taskId);
    await prisma.autopilotStep.updateMany({ where: { userId, recoveryKey: followUpId, status: { in: OPEN } }, data: { status: "EXPIRED", resolvedAt: now } });
    const plan = await prisma.autopilotStep.findFirst({ where: { userId, recoveryKey: followUpId, createdAt: { gte: new Date(now.getTime() - 30 * DAY_MS) } }, orderBy: { createdAt: "desc" }, select: { goalId: true } });
    const remembered = await prisma.projectMemory.updateMany({ where: { userId, sourceRef: memoryRef(followUpId), deletedAt: null }, data: { deletedAt: now } });
    if (plan) {
      const [followUp, goal] = await Promise.all([
        prisma.followUp.findFirst({ where: { id: followUpId, userId }, select: { contactName: true, replyNote: true, replyKind: true } }),
        prisma.planTask.findFirst({ where: { id: plan.goalId, userId, deletedAt: null, status: { not: "DONE" } }, select: { id: true, title: true, dueAt: true, projectId: true, subtasks: { where: { deletedAt: null }, select: { id: true } } } }),
      ]);
      // "I'll get back to you by Friday" isn't the answer yet: the plan stays closed, the next run makes a new one if needed.
      if (followUp && goal && followUp.replyKind !== "waiting") {
        const timeZone = await zoneOf(userId);
        const name = followUp.contactName;
        const note = followUp.replyNote ? `: ${followUp.replyNote}` : "";
        await prisma.autopilotStep.create({
          data: {
            userId, projectId: goal.projectId, goalId: goal.id, kind: "resumed", problem: `${name} replied`, recoveryKey: followUpId,
            title: `${name} replied, so \u201c${goal.title}\u201d can move again`.slice(0, 200), detail: followUp.replyNote?.slice(0, 600) ?? null,
            status: "APPLIED", auto: true, resolvedAt: now,
          },
        });
        if (remembered.count) {
          await prisma.projectMemory.create({ data: { userId, projectId: goal.projectId, kind: "fact", content: `${name} replied on ${shortDate(now, timeZone)}${note}`.slice(0, 280), sourceRef: `autopilot:resume:${followUpId}` } }).catch(() => undefined);
        }
        // Time to pick it up, unless something is already booked in the next three days.
        const ids = [goal.id, ...goal.subtasks.map((sub) => sub.id)];
        const soon = await prisma.calendarEvent.findFirst({ where: { userId, deletedAt: null, taskId: { in: ids }, startsAt: { gte: now, lte: new Date(now.getTime() + 3 * DAY_MS) } }, select: { id: true } });
        if (!soon) {
          const ctx: ToolContext = { userId, projectId: goal.projectId, projectTitle: "", timeZone, email: null };
          const limit = goal.dueAt && goal.dueAt > now ? goal.dueAt : new Date(now.getTime() + 3 * DAY_MS);
          const picked = await pickSlot(ctx, 60, limit, NO_LEARNING, [], now);
          if (picked) {
            const step = await prisma.autopilotStep.create({
              data: {
                userId, projectId: goal.projectId, goalId: goal.id, kind: "book_time", problem: `${name} replied`,
                title: `Book ${slotLabel(picked.slot.start, picked.slot.end, timeZone)} to pick up \u201c${goal.title}\u201d`.slice(0, 200),
                detail: `${name} replied${note}`.slice(0, 600),
                payload: { slotStart: picked.slot.start.toISOString(), slotEnd: picked.slot.end.toISOString(), title: goal.title } as Prisma.InputJsonValue,
              },
            });
            if ((await getSettings(userId)).auto.book_time) await autoApplyStep(step.id, timeZone, now).catch(() => undefined);
          }
        }
      }
    }
    await wakeAutopilot(userId, now);
  } catch (error) {
    console.warn("[recovery] resume failed:", error instanceof Error ? error.message : error);
  }
}
