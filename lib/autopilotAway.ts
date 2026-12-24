import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/autopilot";
import { PRESENTATION_CARD_QUESTION } from "@/lib/presentations";
import { captureHref, presentationHref } from "@/lib/routes";

/**
 * "While you were away" on the Do page: what Autopilot did in the last week (changes it made,
 * follow-ups it sent, documents it wrote), what it got ready for the user (replies and emails
 * waiting in the inbox), what it is still working on, and its checks. Items since the user last
 * looked are marked new.
 */

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 7;

export type AwayItem = {
  id: string;
  /** done: Autopilot (or the user) did it. ready: written and waiting for the user. working: still being written. check: a goal check. */
  state: "done" | "ready" | "working" | "check";
  title: string;
  detail: string | null;
  goalTitle: string | null;
  at: string;
  /** A document to open, or the inbox. */
  link: { href: string; label: string } | null;
  stepId: string | null;
  canUndo: boolean;
  byYou: boolean;
  isNew: boolean;
};

const payloadOf = (value: Prisma.JsonValue) => ((value ?? {}) as Record<string, unknown>);
const text = (value: unknown) => (typeof value === "string" && value ? value : null);
const INBOX = { href: "#inbox-heading", label: "Open inbox" };

export async function awayView(userId: string, now = new Date()) {
  const since = new Date(now.getTime() - WINDOW_DAYS * DAY_MS);
  const [settings, steps, runs, instruction] = await Promise.all([
    getSettings(userId),
    prisma.autopilotStep.findMany({
      where: {
        userId,
        createdAt: { gte: since },
        OR: [
          { status: "APPLIED" },
          { status: { in: ["PROPOSED", "PREPARING", "DRAFTING"] }, kind: { in: ["reply", "outreach", "nudge", "document"] } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
    prisma.scheduledRun.findMany({ where: { userId, kind: "autopilot", status: "READY", createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, title: true, createdAt: true } }),
    prisma.scheduledInstruction.findFirst({ where: { userId, kind: "autopilot", deletedAt: null }, select: { enabled: true } }),
  ]);
  const seenAt = settings.seenAt ? new Date(settings.seenAt) : null;

  const jobIds = steps.map((step) => text(payloadOf(step.payload).jobId)).filter((id): id is string => Boolean(id));
  const goalIds = [...new Set(steps.map((step) => step.goalId))];
  const [jobs, goals] = await Promise.all([
    jobIds.length ? prisma.agentJob.findMany({ where: { userId, id: { in: jobIds } }, select: { id: true, status: true, deckId: true, finishedAt: true } }) : [],
    goalIds.length ? prisma.planTask.findMany({ where: { userId, id: { in: goalIds } }, select: { id: true, title: true } }) : [],
  ]);
  const deckIds = jobs.map((job) => job.deckId).filter((id): id is string => Boolean(id));
  const decks = deckIds.length
    ? await prisma.deck.findMany({ where: { userId, id: { in: deckIds } }, select: { id: true, slug: true, cards: { where: { question: PRESENTATION_CARD_QUESTION }, take: 1, select: { id: true } } } })
    : [];
  const deckLink = new Map(decks.map((deck) => [deck.id, deck.cards.length ? presentationHref(deck.id, deck.slug) : captureHref(deck.id, deck.slug)]));
  const jobOf = new Map(jobs.map((job) => [job.id, job]));
  const titleOf = new Map(goals.map((goal) => [goal.id, goal.title]));

  const items: AwayItem[] = [];
  const isNew = (at: Date, byAutopilot: boolean) => byAutopilot && (!seenAt || at > seenAt);
  for (const step of steps) {
    const payload = payloadOf(step.payload);
    const goalTitle = titleOf.get(step.goalId) ?? text(payload.goalTitle);
    const at = step.resolvedAt ?? step.createdAt;
    const base = { id: step.id, goalTitle, stepId: step.id, detail: step.detail, canUndo: false, byYou: false };
    const job = text(payload.jobId) ? jobOf.get(String(payload.jobId)) : undefined;
    const label = text(payload.label) ?? "document";

    if (step.kind === "document") {
      // Its state is the background job's: still writing, written (with a link), or it stopped.
      if (!job || job.status === "CANCELLED" || job.status === "FAILED") continue;
      const written = job.status === "READY" && job.deckId;
      items.push({
        ...base, state: written ? "done" : "working",
        title: written ? `Wrote a ${label} for \u201c${goalTitle ?? "a goal"}\u201d` : `Writing a ${label} for \u201c${goalTitle ?? "a goal"}\u201d`,
        at: (written && job.finishedAt ? job.finishedAt : at).toISOString(),
        link: written ? { href: deckLink.get(job.deckId!) ?? "#", label: "Open" } : null,
        isNew: isNew(written && job.finishedAt ? job.finishedAt : at, true),
      });
      continue;
    }
    if (step.status === "PREPARING" || step.status === "DRAFTING") {
      items.push({ ...base, state: "working", title: step.title, at: at.toISOString(), link: null, isNew: false });
      continue;
    }
    if (step.status === "PROPOSED") {
      items.push({ ...base, state: "ready", title: step.kind === "reply" ? `Wrote a reply to ${text(payload.contactName) ?? "them"}` : step.kind === "outreach" ? `Wrote an email to ${text(payload.contactName) ?? "someone"}` : `Wrote a follow-up to ${text(payload.contactName) ?? "them"}`, detail: step.detail, at: at.toISOString(), link: INBOX, isNew: isNew(at, true) });
    } else {
      items.push({ ...base, state: "done", title: step.title, at: at.toISOString(), link: null, canUndo: Boolean(step.undo), byYou: !step.auto, isNew: isNew(at, step.auto) });
    }
    // The document an email asked for, written alongside the reply.
    if (job && job.status !== "CANCELLED" && job.status !== "FAILED") {
      const written = job.status === "READY" && job.deckId;
      const name = text(payload.contactName) ?? "they";
      items.push({
        id: `${step.id}:doc`, goalTitle, stepId: null, canUndo: false, byYou: false, detail: null,
        state: written ? "done" : "working",
        title: written ? `Wrote the ${label} ${name} asked for` : `Writing the ${label} ${name} asked for`,
        at: (written && job.finishedAt ? job.finishedAt : at).toISOString(),
        link: written ? { href: deckLink.get(job.deckId!) ?? "#", label: "Open" } : null,
        isNew: Boolean(written) && isNew(job.finishedAt ?? at, true),
      });
    }
  }
  for (const run of runs) {
    items.push({ id: `run:${run.id}`, state: "check", title: run.title.replace(/^Autopilot:\s*/, "Checked your goals: "), detail: null, goalTitle: null, at: run.createdAt.toISOString(), link: null, stepId: null, canUndo: false, byYou: false, isNew: isNew(run.createdAt, true) });
  }
  // What the user dismissed or cleared stays out (a document that finishes later shows again).
  const hidden = new Set(settings.awayHidden);
  const clearedAt = settings.awayClearedAt;
  const shown = items.filter((item) => !hidden.has(awayKey(item)) && (!clearedAt || item.at > clearedAt));
  shown.sort((a, b) => b.at.localeCompare(a.at));
  return {
    items: shown,
    newCount: shown.filter((item) => item.isNew).length,
    seenAt: seenAt?.toISOString() ?? null,
    paused: !instruction?.enabled,
  };
}

export type AwayView = Awaited<ReturnType<typeof awayView>>;

/** What the user dismisses: the item and its state, so the same step shows again when it changes. */
export const awayKey = (item: Pick<AwayItem, "id" | "state">) => `${item.id}|${item.state}`;

async function saveAway(userId: string, change: (record: Record<string, unknown>) => Record<string, unknown>) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { autopilotSettings: true } });
  const record = user?.autopilotSettings && typeof user.autopilotSettings === "object" && !Array.isArray(user.autopilotSettings) ? (user.autopilotSettings as Record<string, unknown>) : {};
  await prisma.user.update({ where: { id: userId }, data: { autopilotSettings: change(record) as Prisma.InputJsonValue } });
}

/** The user dismissed one item. */
export async function hideAwayItem(userId: string, key: string) {
  await saveAway(userId, (record) => {
    const list = Array.isArray(record.awayHidden) ? record.awayHidden.filter((item): item is string => typeof item === "string" && item !== key) : [];
    return { ...record, awayHidden: [...list, key].slice(-200) };
  });
}

/** The user cleared the list: everything so far is gone (and seen); new things show as they happen. */
export async function clearAway(userId: string, now = new Date()) {
  await saveAway(userId, (record) => ({ ...record, awayHidden: [], awayClearedAt: now.toISOString(), seenAt: now.toISOString() }));
}

/** The user looked: what Autopilot did so far is no longer new. */
export async function markAwaySeen(userId: string, now = new Date()) {
  await saveAway(userId, (record) => ({ ...record, seenAt: now.toISOString() }));
}
