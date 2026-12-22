import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { runAfterResponse, track } from "@/lib/analytics";
import { buildBriefing, type BriefingData } from "@/lib/briefing";
import type { ReviewData } from "@/lib/weeklyReview";
import { groupSlipped, splitReviewGoals } from "@/lib/reviewGoals";
import { describeSchedule, formatSchedule, isDaytime, nextRunAt, parseSchedule } from "@/lib/schedule";
import { canSendEmail, emailAddressFor, missingEmailSettings, sendEmail } from "@/lib/email";
import { getAppUrl } from "@/lib/stripe";
import { localDay } from "@/lib/assistant/time";

/**
 * Scheduled instructions (build guide, Feature 3): a general scheduler whose first
 * built-in instruction is the morning briefing. A job claims due rows, runs them (the
 * briefing builder, or the assistant loop with trigger "schedule"), stores the result as
 * a ScheduledRun card, and emails it when the user wants that and it is daytime for them.
 */

export const DEFAULT_BRIEFING_SCHEDULE = "30 7 * * *";
/** A run claimed this long after its time is too stale for a morning briefing. */
const STALE_BRIEFING_MS = 3 * 3_600_000;

// ---------------------------------------------------------------------------
// Signed links in emails (open pixel, click tracking, unsubscribe)

function linkSecret() {
  return process.env.BRIEFING_LINK_SECRET || process.env.CRON_SECRET || process.env.CLERK_SECRET_KEY || "";
}

export function signLink(purpose: string, id: string) {
  const secret = linkSecret();
  if (!secret) return "";
  return createHmac("sha256", secret).update(`${purpose}:${id}`).digest("base64url").slice(0, 32);
}

export function verifyLink(purpose: string, id: string, token: unknown) {
  if (typeof token !== "string" || !token) return false;
  const expected = signLink(purpose, id);
  if (!expected || expected.length !== token.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(token));
}

// ---------------------------------------------------------------------------
// Instructions

export async function ensureBriefingInstruction(userId: string, timeZone?: string | null) {
  const existing = await prisma.scheduledInstruction.findFirst({
    where: { userId, kind: "briefing", deletedAt: null },
    orderBy: { createdAt: "asc" },
  });
  const now = new Date();
  if (!existing) {
    const zone = timeZone || "UTC";
    const created = await prisma.scheduledInstruction.create({
      data: {
        userId,
        kind: "briefing",
        title: "Morning briefing",
        instruction: "Send my morning briefing: today's top three priorities placed on my schedule, follow-ups to chase and upcoming deadlines.",
        schedule: DEFAULT_BRIEFING_SCHEDULE,
        timeZone: zone,
        nextRunAt: nextRunAt(DEFAULT_BRIEFING_SCHEDULE, zone, now),
        enabled: true,
        emailEnabled: true,
      },
    });
    // Two first requests at once can both create one; keep the oldest.
    const all = await prisma.scheduledInstruction.findMany({ where: { userId, kind: "briefing", deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (all.length > 1) {
      await prisma.scheduledInstruction.deleteMany({ where: { id: { in: all.slice(1).map((item) => item.id) } } });
      return prisma.scheduledInstruction.findUniqueOrThrow({ where: { id: all[0].id } });
    }
    return created;
  }
  // Follow the user when they travel: the browser's zone wins.
  if (timeZone && timeZone !== existing.timeZone) {
    return prisma.scheduledInstruction.update({
      where: { id: existing.id },
      data: { timeZone, nextRunAt: existing.enabled ? nextRunAt(existing.schedule, timeZone, now) : existing.nextRunAt },
    });
  }
  return existing;
}

/** Custom scheduled instructions the user's plan allows (the briefing and weekly review aren't counted). */
export async function customInstructionLimit(userId: string) {
  const { entitlementsFor } = await import("@/lib/entitlements");
  const { plan } = await entitlementsFor(userId);
  return plan.features.scheduledInstructions ?? 1000;
}

export class InstructionError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export async function createCustomInstruction(input: {
  userId: string;
  projectId: string | null;
  instruction: string;
  title?: string | null;
  schedule: string;
  timeZone: string;
  emailEnabled?: boolean;
}) {
  const instruction = input.instruction.replace(/\s+/g, " ").trim().slice(0, 1000);
  if (instruction.length < 4) throw new InstructionError("Say what Mate-E should do.");
  const parsed = parseSchedule(input.schedule);
  if (!parsed || !parsed.days.length) throw new InstructionError("Pick at least one day and a time.");
  const { entitlementsFor, getPlans } = await import("@/lib/entitlements");
  const [{ premium, plan }, active] = await Promise.all([
    entitlementsFor(input.userId),
    prisma.scheduledInstruction.count({ where: { userId: input.userId, kind: "custom", deletedAt: null } }),
  ]);
  const limit = plan.features.scheduledInstructions;
  if (limit !== null && active >= limit) {
    const premiumLimit = (await getPlans()).premium.features.scheduledInstructions;
    throw new InstructionError(
      premium
        ? `You can have up to ${limit} scheduled instructions. Remove one first.`
        : `The Free plan includes ${limit} scheduled instruction${limit === 1 ? "" : "s"} besides the briefing. Upgrade to Premium for ${premiumLimit === null ? "unlimited" : `up to ${premiumLimit}`}, or remove one first.`,
      403
    );
  }
  const schedule = formatSchedule(parsed);
  return prisma.scheduledInstruction.create({
    data: {
      userId: input.userId,
      projectId: input.projectId,
      kind: "custom",
      title: (input.title?.trim() || instruction).slice(0, 80),
      instruction,
      schedule,
      timeZone: input.timeZone,
      nextRunAt: nextRunAt(schedule, input.timeZone, new Date()),
      enabled: true,
      emailEnabled: input.emailEnabled ?? true,
    },
  });
}

export function instructionForClient(item: {
  id: string; kind: string; title: string | null; instruction: string; schedule: string; timeZone: string;
  nextRunAt: Date | null; lastRunAt: Date | null; enabled: boolean; emailEnabled: boolean; projectId: string | null;
}) {
  const parsed = parseSchedule(item.schedule);
  return {
    id: item.id,
    kind: item.kind,
    title: item.title || item.instruction.slice(0, 80),
    instruction: item.instruction,
    schedule: item.schedule,
    time: parsed ? `${String(parsed.hour).padStart(2, "0")}:${String(parsed.minute).padStart(2, "0")}` : null,
    days: parsed?.days ?? [],
    description: parsed ? describeSchedule(parsed) : item.schedule,
    timeZone: item.timeZone,
    nextRunAt: item.enabled ? item.nextRunAt?.toISOString() ?? null : null,
    lastRunAt: item.lastRunAt?.toISOString() ?? null,
    enabled: item.enabled,
    emailEnabled: item.emailEnabled,
    projectId: item.projectId,
  };
}

export function runForClient(run: { id: string; kind: string; title: string; body: string; data: unknown; status: string; createdAt: Date; instructionId: string | null; projectId: string | null; openedAt: Date | null }) {
  return {
    id: run.id,
    kind: run.kind,
    title: run.title,
    body: run.body,
    data: run.data,
    status: run.status,
    createdAt: run.createdAt.toISOString(),
    instructionId: run.instructionId,
    projectId: run.projectId,
  };
}

// ---------------------------------------------------------------------------
// Running

/** How a scheduled reply is laid out: it shows as a card on the Do page and as an email. */
const RUN_FORMAT = [
  "Format it as a short, friendly summary:",
  "start with one plain sentence;",
  "when you list things, put a short bold label on its own line (for example **Done today** or **Up next**) with one bullet per item, the item's name in bold followed by a few plain words;",
  "give lengths of time in hours and minutes (\"about 4 hours\"), never as a count of minutes;",
  "name the tasks and goals instead of using words like \"events\" or \"estimated duration\";",
  "if nothing was done, say so kindly in one short line;",
  "end when the information ends, with no closing reminder or advice line.",
].join(" ");

type Instruction = Prisma.ScheduledInstructionGetPayload<{ include: { user: { select: { clerkUserId: true } } } }>;

export type RunOutcome = { runId: string | null; status: "READY" | "SKIPPED" | "FAILED"; emailed: boolean };

export async function runInstruction(instruction: Instruction, now = new Date(), options: { email?: boolean } = {}): Promise<RunOutcome> {
  let title = instruction.title || "Scheduled instruction";
  let body = "";
  let data: Prisma.InputJsonValue | undefined;
  let status: RunOutcome["status"] = "READY";
  let projectId = instruction.projectId;

  try {
    if (instruction.kind === "briefing") {
      const briefing = await buildBriefing(instruction.userId, instruction.timeZone, now);
      title = briefing.title;
      body = briefing.body;
      data = briefing.data as unknown as Prisma.InputJsonValue;
      status = briefing.status;
    } else if (instruction.kind === "weekly_review") {
      const { buildWeeklyReview } = await import("@/lib/weeklyReview");
      const review = await buildWeeklyReview(instruction.userId, instruction.timeZone, now);
      title = review.title;
      body = review.body;
      data = review.data as unknown as Prisma.InputJsonValue;
      status = review.status;
    } else if (instruction.kind === "autopilot") {
      const { runAutopilot } = await import("@/lib/autopilot");
      const result = await runAutopilot(instruction.userId, instruction.timeZone, now);
      title = result.title;
      body = result.body;
      data = result.data as unknown as Prisma.InputJsonValue;
      status = result.status;
    } else {
      const { runAssistant } = await import("@/lib/assistant/run");
      if (!projectId) projectId = (await getActiveWorkspaceProject(instruction.userId)).id;
      const result = await runAssistant({
        userId: instruction.userId,
        projectId,
        timeZone: instruction.timeZone,
        message: `${instruction.instruction}\n\n(This is your scheduled instruction "${title}". Do it now and report the result to the user in under 150 words. ${RUN_FORMAT})`,
        trigger: "schedule",
        feature: `scheduled_${instruction.kind}`,
      });
      body = result.reply;
      data = { actions: result.actions, suggestions: result.suggestions } as unknown as Prisma.InputJsonValue;
    }
  } catch (error) {
    console.error("[scheduled] run failed:", instruction.id, error instanceof Error ? error.message : error);
    status = "FAILED";
    body = "Mate-E couldn't complete this run. It will try again at the next scheduled time.";
  }

  const run = await prisma.scheduledRun.create({
    data: { userId: instruction.userId, instructionId: instruction.id, projectId, kind: instruction.kind, title: title.slice(0, 160), body, data, status },
    select: { id: true },
  });

  let emailed = false;
  const wantsEmail = options.email ?? instruction.emailEnabled;
  if (status === "READY" && wantsEmail && isDaytime(now, instruction.timeZone)) {
    emailed = await emailRun(run.id, instruction).catch((error) => {
      console.error("[scheduled] email failed:", error instanceof Error ? error.message : error);
      return false;
    });
  }
  runAfterResponse(() => track(instruction.userId, "scheduled_run", { projectId, properties: { kind: instruction.kind, status, emailed } }));
  return { runId: run.id, status, emailed };
}

/** Weekday (0 = Sunday) in the user's time zone. */
export function localWeekday(date: Date, timeZone: string) {
  return localDay(date, timeZone).weekday;
}

export const WEEKLY_BRIEFING_DAY = 1; // Monday

/** Daily briefings every day; a weekly digest only on Mondays. */
export async function briefingDueToday(userId: string, timeZone: string, now: Date) {
  const { can } = await import("@/lib/entitlements");
  if (await can(userId, "dailyBriefing")) return true;
  return localWeekday(now, timeZone) === WEEKLY_BRIEFING_DAY;
}

/** Claim and run every due instruction, oldest first, within a time budget. */
export async function processDueInstructions(now = new Date(), budgetMs = 45_000) {
  const started = Date.now();
  // Follow-ups past their wait-until date surface on the Do page and in briefings. Flagged first:
  // a goal now stuck on a missing reply wakes Autopilot, which then runs in this same pass.
  const { flagDueFollowUps } = await import("@/lib/followUps");
  const followUpsDue = await flagDueFollowUps(now).catch(() => 0);
  const due = await prisma.scheduledInstruction.findMany({
    where: { enabled: true, deletedAt: null, nextRunAt: { lte: now } },
    orderBy: { nextRunAt: "asc" },
    take: 25,
    include: { user: { select: { clerkUserId: true } } },
  });
  const summary = { due: due.length, ran: 0, skipped: 0, failed: 0, emailed: 0, stale: 0, followUpsDue };

  for (const instruction of due) {
    if (Date.now() - started > budgetMs) break;
    // Autopilot can make a couple of AI calls; start it only with time to finish, else the next tick takes it.
    if (instruction.kind === "autopilot" && budgetMs - (Date.now() - started) < 30_000) continue;
    const scheduledFor = instruction.nextRunAt!;
    // Claim it by moving nextRunAt forward; another worker that read the same row loses.
    const claim = await prisma.scheduledInstruction.updateMany({
      where: { id: instruction.id, nextRunAt: scheduledFor },
      data: { nextRunAt: nextRunAt(instruction.schedule, instruction.timeZone, now), lastRunAt: now },
    });
    if (!claim.count) continue;
    if (instruction.kind === "briefing" && now.getTime() - scheduledFor.getTime() > STALE_BRIEFING_MS) {
      summary.stale++;
      continue;
    }
    // On a plan with a weekly digest, the briefing goes out on Mondays only.
    if (instruction.kind === "briefing" && !(await briefingDueToday(instruction.userId, instruction.timeZone, now))) {
      summary.skipped++;
      continue;
    }
    const outcome = await runInstruction(instruction, now);
    if (outcome.status === "READY") summary.ran++;
    else if (outcome.status === "SKIPPED") summary.skipped++;
    else summary.failed++;
    if (outcome.emailed) summary.emailed++;
  }
  return summary;
}

// ---------------------------------------------------------------------------
// Email

/**
 * Whether scheduled results really reach people by email: sending is set up, and an email went
 * out in the last two weeks (a run's, or the owner's test). Until then the app doesn't promise
 * email. Nothing else depends on it: runs still try to send, so this turns true by itself.
 */
export async function emailDeliveryWorks(now = new Date()) {
  if (missingEmailSettings().length) return false;
  const since = new Date(now.getTime() - 14 * 86_400_000);
  const sent = await Promise.all([
    prisma.scheduledRun.findFirst({ where: { emailedAt: { gte: since } }, select: { id: true } }),
    prisma.analyticsEvent.findFirst({ where: { name: "email_test_sent", createdAt: { gte: since } }, select: { id: true } }),
  ]).catch(() => []);
  return sent.some(Boolean);
}

export function trackedUrl(runId: string, path: string) {
  const token = signLink("click", runId);
  const base = getAppUrl().replace(/\/$/, "");
  if (!token) return `${base}${path}`;
  return `${base}/api/briefings/${runId}/go?t=${token}&to=${encodeURIComponent(path)}`;
}

export function unsubscribeUrl(instructionId: string) {
  const token = signLink("unsubscribe", instructionId);
  return token ? `${getAppUrl().replace(/\/$/, "")}/api/briefings/unsubscribe?i=${instructionId}&t=${token}` : null;
}

async function emailRun(runId: string, instruction: Instruction) {
  if (!canSendEmail()) return false;
  const to = await emailAddressFor(instruction.user.clerkUserId);
  if (!to) return false;
  const run = await prisma.scheduledRun.findUnique({ where: { id: runId } });
  if (!run) return false;

  const html = renderRunEmail(run, instruction.id);
  const unsubscribe = unsubscribeUrl(instruction.id);
  const result = await sendEmail({
    to,
    subject: run.title,
    html,
    headers: unsubscribe ? { "List-Unsubscribe": `<${unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined,
  });
  if (!result.ok) {
    console.error("[scheduled] Resend failed:", result.reason);
    return false;
  }
  await prisma.scheduledRun.update({ where: { id: runId }, data: { emailedAt: new Date() } });
  return true;
}

/** Email a run that was stored outside runInstruction (an Autopilot recovery alert). Its "Stop these emails" link turns off that instruction's emails. */
export async function emailRunById(runId: string) {
  const run = await prisma.scheduledRun.findUnique({ where: { id: runId }, select: { instructionId: true } });
  if (!run?.instructionId) return false;
  const instruction = await prisma.scheduledInstruction.findUnique({ where: { id: run.instructionId }, include: { user: { select: { clerkUserId: true } } } });
  if (!instruction) return false;
  return emailRun(runId, instruction);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character] || character);
}

/** **bold** in already escaped text. */
function emailInline(text: string) {
  return escapeHtml(text).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_]+)__/g, "<strong>$1</strong>");
}

/** The reply's light formatting (bold, bullet and numbered lists, headings) as email HTML; everything else is escaped text. */
function emailBodyHtml(body: string) {
  const out: string[] = [];
  // Held in an object so TypeScript does not narrow it away inside flush.
  const state: { list: { tag: "ul" | "ol"; items: string[] } | null } = { list: null };
  const flush = () => {
    const list = state.list;
    if (list) out.push(`<${list.tag} style="margin:0 0 10px;padding-left:20px;line-height:1.55">${list.items.map((item) => `<li style="margin:0 0 4px">${item}</li>`).join("")}</${list.tag}>`);
    state.list = null;
  };
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const bullet = /^[-*\u2022]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const tag = bullet ? "ul" : "ol";
      if (state.list?.tag !== tag) { flush(); state.list = { tag, items: [] }; }
      state.list!.items.push(emailInline((bullet ?? numbered)![1]));
      continue;
    }
    flush();
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    out.push(heading ? `<p style="margin:12px 0 6px;font-weight:600;color:#0f172a">${emailInline(heading[1])}</p>` : `<p style="margin:0 0 10px;line-height:1.55">${emailInline(line)}</p>`);
  }
  flush();
  return out.join("");
}

export function renderRunEmail(run: { id: string; kind: string; title: string; body: string; data: Prisma.JsonValue | null }, instructionId: string) {
  const base = getAppUrl().replace(/\/$/, "");
  const button = (label: string, path: string) =>
    `<a href="${escapeHtml(trackedUrl(run.id, path))}" style="display:inline-block;margin:2px 6px 2px 0;padding:6px 12px;border-radius:999px;border:1px solid #cbd5e1;color:#0f172a;text-decoration:none;font-size:13px">${escapeHtml(label)}</a>`;
  const paragraphs = emailBodyHtml(run.body);

  let itemsHtml = "";
  if (run.kind === "briefing" && run.data && typeof run.data === "object") {
    const data = run.data as unknown as BriefingData;
    const tz = data.timeZone || "UTC";
    const time = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
    itemsHtml = (data.items ?? []).map((item, index) => `
      <div style="border:1px solid #e2e8f0;border-radius:14px;padding:12px 14px;margin:0 0 10px">
        <div style="font-weight:600;color:#0f172a">${index + 1}. ${escapeHtml(item.title)}</div>
        <div style="font-size:12px;color:#64748b;margin:2px 0 8px">${escapeHtml(item.projectTitle)} · ${escapeHtml(item.reasons.join(", "))}${item.slotStart && item.slotEnd ? ` · ${escapeHtml(time(item.slotStart))}–${escapeHtml(time(item.slotEnd))}` : ""}</div>
        ${button("Done", `/do?briefing=${run.id}&task=${item.taskId}&act=done`)}${button("Snooze to tomorrow", `/do?briefing=${run.id}&task=${item.taskId}&act=snooze`)}${item.slotStart ? button("Add to calendar", `/do?briefing=${run.id}&task=${item.taskId}&act=calendar`) : ""}
      </div>`).join("");
    const day = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
    itemsHtml += (data.reschedules ?? []).map((item) => `
      <div style="border:1px solid #fde68a;background:#fffbeb;border-radius:14px;padding:12px 14px;margin:0 0 10px">
        <div style="font-size:14px;color:#78350f">${item.missed ? "Missed" : "Not checked off"}: <strong>${escapeHtml(item.title)}</strong>${item.title !== item.goalTitle ? ` · ${escapeHtml(item.goalTitle)}` : ""}</div>
        <div style="margin-top:8px">${button(`Move to ${day(item.slotStart)}, ${time(item.slotStart)}`, `/do?briefing=${run.id}&event=${item.eventId}&act=reschedule`)}</div>
      </div>`).join("");
  }

  if (run.kind === "weekly_review" && run.data && typeof run.data === "object") {
    const data = run.data as unknown as ReviewData;
    const goalRow = (goal: ReviewData["goals"][number]) => {
      const percent = goal.share === null ? null : Math.round(goal.share * 100);
      const color = goal.status === "behind" || goal.status === "past_target" ? "#b45309" : goal.status === "done" ? "#047857" : "#334155";
      return `
      <div style="border:1px solid #e2e8f0;border-radius:14px;padding:12px 14px;margin:0 0 10px">
        <div style="font-weight:600;color:#0f172a">${escapeHtml(goal.title)}</div>
        <div style="font-size:12px;color:${color};margin:2px 0 6px">${escapeHtml(goal.summary)}${percent === null ? "" : ` · ${percent}%`} · ${goal.completedThisWeek} done this week</div>
        ${percent === null ? "" : `<div style="height:6px;border-radius:999px;background:#e2e8f0"><div style="height:6px;border-radius:999px;background:#0f766e;width:${percent}%"></div></div>`}
      </div>`;
    };
    // The email keeps to the goals that matter most this week; the rest are a tap away in Mate-E.
    const shown = splitReviewGoals(data.goals ?? []).active.slice(0, 4);
    const more = (data.goals ?? []).length - shown.length;
    const slipped = groupSlipped(data.slipped ?? []);
    itemsHtml = shown.map(goalRow).join("")
      + (more > 0 ? `<p style="margin:0 0 10px;font-size:13px;color:#475569">${shown.length ? `And ${more} more goal${more === 1 ? "" : "s"}` : `${more} goal${more === 1 ? "" : "s"} with nothing on the calendar yet`} in Mate-E.</p>` : "")
      + (slipped.length ? `<p style="margin:0 0 10px;font-size:13px;color:#475569"><strong>Slipped:</strong> ${slipped.slice(0, 4).map((item) => escapeHtml(item.title)).join(", ")}${slipped.length > 4 ? ` and ${slipped.length - 4} more` : ""}</p>` : "")
      + (data.adjustment ? `<p style="margin:0 0 12px;padding:10px 12px;border-radius:12px;background:#f0fdfa;color:#134e4a;font-size:14px"><strong>Next week:</strong> ${escapeHtml(data.adjustment)}</p>` : "");
  }

  const pixelToken = signLink("open", run.id);
  const pixel = pixelToken ? `<img src="${base}/api/briefings/${run.id}/open?t=${pixelToken}" width="1" height="1" alt="" style="display:block;border:0">` : "";
  const unsubscribe = unsubscribeUrl(instructionId);
  return `<!doctype html><html><body style="margin:0;background:#f8fafc;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <div style="max-width:560px;margin:0 auto;padding:24px 16px">
    <div style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#0f766e;font-weight:700">Mate-E</div>
    <h1 style="font-size:20px;margin:6px 0 14px">${escapeHtml(run.title)}</h1>
    <div style="background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:18px">
      ${paragraphs}
      ${itemsHtml}
      ${button("Open in Mate-E", `/do?briefing=${run.id}`)}
    </div>
    <p style="font-size:12px;color:#64748b;margin-top:16px">You get this because it is scheduled in Mate-E.${unsubscribe ? ` <a href="${escapeHtml(unsubscribe)}" style="color:#64748b">Stop these emails</a>.` : ""}</p>
    ${pixel}
  </div></body></html>`;
}
