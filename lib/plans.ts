import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { callLLMWithTools, type ToolDefinition } from "@/lib/aiClient";
import { markAiRunAccepted, recordAiRun } from "@/lib/aiRuns";
import { runAfterResponse, track } from "@/lib/analytics";
import { createTask, TaskError } from "@/lib/tasks";
import { findFreeSlots, type ToolContext } from "@/lib/assistant/tools";
import { expandBusy } from "@/lib/calendarPlanner";
import { describeNow, formatLocal, parseLocalDateTime, zonedTimeToUtc } from "@/lib/assistant/time";

/**
 * "Build a plan from your calendar" (build guide, Feature 1: goal -> task tree).
 *
 * generatePlan asks the model for a task tree, then schedules a work block for each task
 * in the user's free time (working hours, around existing events). Nothing is saved: the
 * user reviews and edits the proposal, and applyPlan saves what they kept as one undoable
 * action.
 */

export const MAX_PLAN_TASKS = 10;
export const MAX_PLAN_SUBTASKS = 6;
const DEFAULT_HORIZON_DAYS = 14;
const MAX_HORIZON_DAYS = 60;

export type PlanSubtask = { key: string; title: string; estimateMinutes: number | null };

export type PlanTask = {
  key: string;
  title: string;
  notes: string;
  priority: 1 | 2 | 3;
  estimateMinutes: number | null;
  /** Local due date YYYY-MM-DD, or date and time YYYY-MM-DDTHH:mm. */
  due: string | null;
  subtasks: PlanSubtask[];
  /** Suggested work block in local time, YYYY-MM-DDTHH:mm. */
  block: { start: string; end: string } | null;
  /** No free time before its due date or the deadline: left unbooked. */
  noSlot?: boolean;
};

export type PlanProposal = {
  title: string;
  summary: string;
  tasks: PlanTask[];
  /** AiRun that produced the plan, so applying it can mark the run accepted. */
  runId: string | null;
};

export class PlanError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const PLAN_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "propose_plan",
    description: "Return the plan as a short ordered list of tasks with optional subtasks.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short plan name, 2-6 words." },
        summary: { type: "string", description: "One or two plain sentences on the approach." },
        tasks: {
          type: "array",
          minItems: 1,
          maxItems: MAX_PLAN_TASKS,
          items: {
            type: "object",
            properties: {
              title: { type: "string", description: "Verb-first, finishable in one sitting or one work block." },
              notes: { type: "string", description: "Optional, one line." },
              priority: { type: "integer", enum: [1, 2, 3], description: "1 high, 2 normal, 3 low." },
              estimate_minutes: { type: "integer", description: "Realistic total effort, 15-240." },
              due: { type: "string", description: "Local due date YYYY-MM-DD, or YYYY-MM-DDTHH:mm when the time matters, or empty if none." },
              subtasks: {
                type: "array",
                maxItems: MAX_PLAN_SUBTASKS,
                items: {
                  type: "object",
                  properties: { title: { type: "string" }, estimate_minutes: { type: "integer" } },
                  required: ["title"],
                  additionalProperties: false,
                },
              },
            },
            required: ["title", "priority", "estimate_minutes", "due"],
            additionalProperties: false,
          },
        },
      },
      required: ["title", "summary", "tasks"],
      additionalProperties: false,
    },
  },
};

const PLAN_RULES = [
  "You are Mate-E, planning work for one person. Turn their goal into a short, ordered plan they can start today.",
  "- Return 3 to 8 top-level tasks in the order they should happen. Add subtasks only where a task has clear separate steps.",
  "- Titles are concrete and verb-first (\"Draft the launch email\", not \"Email\").",
  "- Estimates are honest effort in minutes. Split anything over 4 hours into separate tasks.",
  "- Due dates are local YYYY-MM-DD (add THH:mm only when a time matters), never before now, and before the deadline when there is one. The deadline is a hard limit, including its time of day. Spread work out; leave a buffer before the deadline.",
  "- Look at the calendar load: avoid putting due dates on days that are already full.",
  "- Do not repeat tasks the person already has open.",
  "- No owners, teams or sprints unless the person asks. Write for one person.",
].join("\n");

/** Planning one task: its steps become the plan, saved as subtasks under it. */
const TASK_RULES = [
  "You are planning ONE task, not a whole project. Break it into 2 to 8 ordered steps the person can do one at a time.",
  "- Return each step as a top-level task in the tool call, with an empty subtasks list.",
  "- Each step is concrete, verb-first and finishable in one sitting.",
  "- Don't repeat steps the task already has.",
].join("\n");

export type PlanTarget = { title: string; notes?: string | null; due?: string | null; existingSteps?: string[] };

const str = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

function clampEstimate(value: unknown) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(Math.max(n, 5), 8 * 60);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm" (seconds and a space separator are tolerated). */
export function normalizeDue(value: unknown): string | null {
  const text = str(value, 25).replace(" ", "T");
  if (DATE_RE.test(text)) return text;
  const withTime = text.slice(0, 16);
  if (DATE_TIME_RE.test(withTime)) {
    const [hour, minute] = withTime.slice(11).split(":").map(Number);
    return hour < 24 && minute < 60 ? withTime : withTime.slice(0, 10);
  }
  return null;
}

/**
 * The moment a due date or deadline ends: its time when it has one, otherwise the end of
 * that local day.
 */
export function dueMoment(due: string, timeZone: string) {
  if (DATE_TIME_RE.test(due)) return parseLocalDateTime(due, timeZone) ?? endOfLocalDay(due.slice(0, 10), timeZone);
  return endOfLocalDay(due, timeZone);
}

/** A task's due date, kept between now and the deadline. */
function clampDue(value: unknown, now: Date, timeZone: string, deadline: string | null) {
  const due = normalizeDue(value);
  if (!due) return null;
  const today = localDateString(now, timeZone);
  if (deadline && dueMoment(due, timeZone) > dueMoment(deadline, timeZone)) return deadline;
  if (due.slice(0, 10) < today || dueMoment(due, timeZone) < now) return deadline && deadline.slice(0, 10) === today ? deadline : today;
  return due;
}

function describeDue(due: string) {
  return DATE_TIME_RE.test(due) ? `${due.slice(0, 10)} at ${due.slice(11)}` : due;
}

function localDateString(date: Date, timeZone: string) {
  return formatLocal(date, timeZone).slice(0, 10);
}

function endOfLocalDay(dateString: string, timeZone: string) {
  const [year, month, day] = dateString.split("-").map(Number);
  return zonedTimeToUtc(year, month, day, 23, 59, timeZone);
}

/** One line per day for the next two weeks: how much of the working day is already booked. */
async function calendarLoad(userId: string, timeZone: string, from: Date, to: Date) {
  const events = await prisma.calendarEvent.findMany({
    where: { userId, deletedAt: null, allDay: false, startsAt: { lt: to }, endsAt: { gt: from } },
    select: { title: true, startsAt: true, endsAt: true },
    orderBy: { startsAt: "asc" },
    take: 200,
  });
  const byDay = new Map<string, { minutes: number; titles: string[] }>();
  for (const event of events) {
    const key = localDateString(event.startsAt, timeZone);
    const entry = byDay.get(key) ?? { minutes: 0, titles: [] };
    entry.minutes += Math.max(0, Math.round((event.endsAt.getTime() - event.startsAt.getTime()) / 60_000));
    if (entry.titles.length < 3) entry.titles.push(event.title);
    byDay.set(key, entry);
  }
  if (!byDay.size) return "Calendar: nothing booked in the next two weeks.";
  return [
    "Calendar load (local dates):",
    ...[...byDay.entries()].map(([day, entry]) => `- ${day}: ${Math.round(entry.minutes / 6) / 10}h booked (${entry.titles.join(", ")})`),
  ].join("\n");
}

export async function generatePlan(input: {
  userId: string;
  projectId: string;
  objective: string;
  notes?: string;
  deadline?: string | null;
  timeZone: string;
  now?: Date;
  /** Planning for a project that doesn't exist yet: use this name and no existing tasks. */
  newProjectTitle?: string | null;
  /** The task being planned (existing or new). Its steps become the plan. */
  task?: PlanTarget | null;
}): Promise<PlanProposal> {
  const objective = str(input.objective, 600);
  if (!objective) throw new PlanError("Describe what you want to get done first.");
  const notes = typeof input.notes === "string" ? input.notes.trim().slice(0, 3000) : "";
  const now = input.now ?? new Date();
  const { timeZone } = input;
  const deadline = input.deadline ? normalizeDue(input.deadline) : null;
  const deadlineEnd = deadline ? dueMoment(deadline, timeZone) : null;
  if (deadlineEnd && deadlineEnd <= now) throw new PlanError("That deadline has already passed. Pick a later date or time.");
  // Blocks never go past the deadline; with none, plan about two weeks out.
  const horizonEnd = new Date(Math.min(
    deadlineEnd ? deadlineEnd.getTime() : now.getTime() + DEFAULT_HORIZON_DAYS * 86_400_000,
    now.getTime() + MAX_HORIZON_DAYS * 86_400_000
  ));

  const [project, openTasks, load] = await Promise.all([
    prisma.workspaceProject.findFirst({
      where: { id: input.projectId, userId: input.userId, deletedAt: null },
      select: { id: true, title: true, goal: true },
    }),
    prisma.planTask.findMany({
      where: { userId: input.userId, projectId: input.projectId, deletedAt: null, status: { not: "DONE" }, parentId: null },
      select: { title: true, dueAt: true },
      orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { position: "asc" }],
      take: 30,
    }),
    calendarLoad(input.userId, timeZone, now, new Date(now.getTime() + 14 * 86_400_000)),
  ]);
  if (!project) throw new PlanError("Project not found.", 404);
  const newProjectTitle = input.newProjectTitle?.trim().slice(0, 160) || null;
  if (newProjectTitle) openTasks.length = 0;

  const context = [
    `Now: ${describeNow(now, timeZone)} (${timeZone})`,
    newProjectTitle ? `Project: ${newProjectTitle} (new project)` : `Project: ${project.title}${project.goal ? ` (goal: ${project.goal})` : ""}`,
    deadline ? `Deadline: ${describeDue(deadline)}${DATE_TIME_RE.test(deadline) ? "" : " (end of day)"}. Everything must be finished before it.` : "Deadline: none given. Plan roughly the next two weeks.",
    input.task
      ? [
          `Task to plan: ${str(input.task.title, 160)}${input.task.due ? ` (due ${describeDue(input.task.due)})` : ""}`,
          input.task.notes ? `Task details: ${str(input.task.notes, 1000)}` : "",
          input.task.existingSteps?.length ? `Steps it already has:\n${input.task.existingSteps.map((step) => `- ${step}`).join("\n")}` : "",
        ].filter(Boolean).join("\n")
      : "",
    openTasks.length
      ? `Open tasks already in the project:\n${openTasks.map((task) => `- ${task.title}${task.dueAt ? ` (due ${localDateString(task.dueAt, timeZone)})` : ""}`).join("\n")}`
      : "Open tasks already in the project: none.",
    load,
  ].join("\n\n");

  const response = await callLLMWithTools(
    [
      { role: "system", content: input.task ? `${PLAN_RULES}\n\n${TASK_RULES}` : PLAN_RULES },
      { role: "system", content: context },
      { role: "user", content: `${input.task ? "Plan this task" : "Goal"}: ${objective}${notes ? `\n\nNotes:\n${notes}` : ""}` },
    ],
    [PLAN_TOOL],
    { toolChoice: { function: "propose_plan" }, maxTokens: 1800, temperature: 0.3, timeoutMs: 45_000 }
  );
  const runId = await recordAiRun(
    { feature: "plan_builder", trigger: "chat", userId: input.userId, projectId: project.id },
    response.ok
      ? { model: response.model, ok: true, inputTokens: response.usage.inputTokens, outputTokens: response.usage.outputTokens }
      : { model: process.env.OPENAI_ASSISTANT_MODEL || process.env.OPENAI_MODEL || "gpt-4o-mini", ok: false },
    null
  );
  runAfterResponse(() => track(input.userId, "ai_request", { projectId: project.id, properties: { feature: "plan_builder" } }));
  if (!response.ok) throw new PlanError("The planner is unavailable right now. Try again in a moment.", 503);

  const call = response.toolCalls.find((item) => item.function.name === "propose_plan");
  let raw: Record<string, unknown> = {};
  try {
    raw = call ? (JSON.parse(call.function.arguments) as Record<string, unknown>) : {};
  } catch {
    raw = {};
  }
  const rawTasks = Array.isArray(raw.tasks) ? raw.tasks.slice(0, MAX_PLAN_TASKS) : [];
  const tasks: PlanTask[] = [];
  rawTasks.forEach((item, index) => {
    const task = (item ?? {}) as Record<string, unknown>;
    const title = str(task.title, 160);
    if (!title) return;
    const subtasks = (Array.isArray(task.subtasks) ? task.subtasks : [])
      .slice(0, MAX_PLAN_SUBTASKS)
      .map((sub, subIndex) => {
        const record = (sub ?? {}) as Record<string, unknown>;
        return { key: `t${index}-s${subIndex}`, title: str(record.title, 160), estimateMinutes: clampEstimate(record.estimate_minutes) };
      })
      .filter((sub) => sub.title);
    const priority = [1, 2, 3].includes(Number(task.priority)) ? (Number(task.priority) as 1 | 2 | 3) : 2;
    tasks.push({
      key: `t${index}`,
      title,
      notes: str(task.notes, 300),
      priority,
      estimateMinutes: clampEstimate(task.estimate_minutes),
      due: clampDue(task.due, now, timeZone, deadline),
      // A task's steps are one level: no sub-steps.
      subtasks: input.task ? [] : subtasks,
      block: null,
    });
  });
  if (!tasks.length) throw new PlanError("The planner did not return any tasks. Try describing the goal in a bit more detail.", 502);

  await scheduleBlocks(tasks, { userId: input.userId, projectId: project.id, projectTitle: project.title, timeZone, email: null }, now, horizonEnd, deadline);

  return {
    title: input.task ? str(input.task.title, 80) : str(raw.title, 80) || str(objective, 80),
    summary: str(raw.summary, 400),
    tasks,
    runId,
  };
}

const MAX_PLANNED_MINUTES_PER_DAY = 240;
const MAX_BLOCK_MINUTES = 240;
const BREAK_MINUTES = 30;

const blockMinutesFor = (estimate: number | null) => Math.min(Math.max(Math.ceil((estimate ?? 60) / 30) * 30, 30), MAX_BLOCK_MINUTES);

/** Days already at the daily cap of plan work, as busy time for a block of this length. */
function capBusy(minutesByDay: Map<string, number>, minutes: number, timeZone: string) {
  const busy: Array<{ start: Date; end: Date }> = [];
  for (const [day, used] of minutesByDay) {
    if (used + minutes > MAX_PLANNED_MINUTES_PER_DAY) {
      const [year, month, date] = day.split("-").map(Number);
      busy.push({ start: zonedTimeToUtc(year, month, date, 0, 0, timeZone), end: endOfLocalDay(day, timeZone) });
    }
  }
  return busy;
}

/**
 * The first free slot for a block that ends by `limit`, around the calendar and `reserved`.
 * Tries `after` first (to keep plan order), then anywhere from now. A long task that has no
 * room for its whole block gets a shorter first session (at least an hour) instead.
 */
async function slotBefore(
  ctx: ToolContext,
  options: { now: Date; after: Date; limit: Date; minutes: number; reserved: Array<{ start: Date; end: Date }>; minutesByDay: Map<string, number> }
) {
  const { now, limit } = options;
  if (limit <= now) return null;
  const lengths = [options.minutes, ...(options.minutes > 60 ? [60] : [])];
  for (const minutes of lengths) {
    const extraBusy = [...options.reserved, ...capBusy(options.minutesByDay, minutes, ctx.timeZone)];
    const starts = options.after > now && options.after < limit ? [options.after, now] : [now];
    for (const from of starts) {
      const [slot] = await findFreeSlots(ctx, { from, to: limit, durationMinutes: minutes, count: 1, extraBusy });
      if (slot && slot.end <= limit) return { ...slot, minutes };
    }
  }
  return null;
}

/**
 * Give each task one work block in free time (working hours, around existing events and the
 * plan's other blocks), in plan order where possible. Every block ends before the task's due
 * time and the plan deadline: a task with no room before them is left unbooked and marked,
 * never booked late. One block per task, up to 4 hours (longer tasks get their first session
 * booked), a short break between blocks and at most 4 hours of plan work on one day.
 */
async function scheduleBlocks(tasks: PlanTask[], ctx: ToolContext, now: Date, horizonEnd: Date, deadline: string | null) {
  const reserved: Array<{ start: Date; end: Date }> = [];
  const minutesByDay = new Map<string, number>();
  let after = now;
  for (const task of tasks) {
    const minutes = blockMinutesFor(task.estimateMinutes);
    const dueEnd = task.due ? dueMoment(task.due, ctx.timeZone) : null;
    const limit = new Date(Math.min(dueEnd?.getTime() ?? Infinity, horizonEnd.getTime()));
    let slot = await slotBefore(ctx, { now, after, limit, minutes, reserved, minutesByDay });
    // The model's due date for a step is a guess; the deadline is the user's. When the step
    // doesn't fit before its own due date, book it before the deadline and move the due date.
    if (!slot && limit < horizonEnd) {
      slot = await slotBefore(ctx, { now, after, limit: horizonEnd, minutes, reserved, minutesByDay });
      if (slot) {
        const day = localDateString(slot.end, ctx.timeZone);
        task.due = deadline && deadline.slice(0, 10) === day ? deadline : day;
      }
    }
    if (!slot) {
      task.noSlot = true;
      continue;
    }
    reserved.push({ start: slot.start, end: new Date(slot.end.getTime() + BREAK_MINUTES * 60_000) });
    const day = localDateString(slot.start, ctx.timeZone);
    minutesByDay.set(day, (minutesByDay.get(day) ?? 0) + slot.minutes);
    if (slot.start > after) after = slot.start;
    task.block = { start: formatLocal(slot.start, ctx.timeZone).slice(0, 16), end: formatLocal(slot.end, ctx.timeZone).slice(0, 16) };
  }
}

/**
 * One free work block for a task in a draft plan (a step the user added, or one the first
 * pass couldn't fit). Same rules as scheduleBlocks: it ends before the step's due time and
 * the plan deadline (or within 60 days when neither is set); around the calendar and the
 * draft's other blocks with a break; at most 4 hours of plan work a day. Returns local
 * "YYYY-MM-DDTHH:mm" times, or null when nothing fits before the due date.
 */
export async function findPlanSlot(
  ctx: ToolContext,
  input: { estimateMinutes?: unknown; due?: unknown; deadline?: unknown; reserved?: unknown; now?: Date }
) {
  const now = input.now ?? new Date();
  const minutes = blockMinutesFor(clampEstimate(input.estimateMinutes));
  const reserved: Array<{ start: Date; end: Date }> = [];
  const minutesByDay = new Map<string, number>();
  for (const item of Array.isArray(input.reserved) ? input.reserved.slice(0, 20) : []) {
    const record = (item ?? {}) as { start?: unknown; end?: unknown };
    const start = parseLocalDateTime(record.start, ctx.timeZone, 9);
    const end = parseLocalDateTime(record.end, ctx.timeZone, 10);
    if (!start || !end || end <= start) continue;
    reserved.push({ start, end: new Date(end.getTime() + BREAK_MINUTES * 60_000) });
    const day = localDateString(start, ctx.timeZone);
    minutesByDay.set(day, (minutesByDay.get(day) ?? 0) + Math.round((end.getTime() - start.getTime()) / 60_000));
  }
  const due = normalizeDue(input.due);
  const deadline = normalizeDue(input.deadline);
  const limit = new Date(Math.min(
    due ? dueMoment(due, ctx.timeZone).getTime() : Infinity,
    deadline ? dueMoment(deadline, ctx.timeZone).getTime() : Infinity,
    now.getTime() + MAX_HORIZON_DAYS * 86_400_000
  ));
  const slot = await slotBefore(ctx, { now, after: now, limit, minutes, reserved, minutesByDay });
  if (!slot) return null;
  return { start: formatLocal(slot.start, ctx.timeZone).slice(0, 16), end: formatLocal(slot.end, ctx.timeZone).slice(0, 16) };
}

/** What the client sends back after review: only the tasks and subtasks the user kept. */
export type PlanApplyInput = {
  title?: unknown;
  runId?: unknown;
  tasks?: unknown;
  /** Set when this save created the project; undo then removes it if it is still empty. */
  createdProjectId?: string | null;
  /** Task-oriented plan: the steps are saved as subtasks of this task (existing, or new). */
  parent?: { id: string } | { title: string; notes?: string; due?: string | null } | null;
  /** Plan deadline, YYYY-MM-DD or YYYY-MM-DDTHH:mm: no block may end after it. */
  deadline?: unknown;
  now?: Date;
};

/** Local date or date-time to the saved due moment: a bare date means 5pm that day. */
function dueToDate(value: unknown, timeZone: string) {
  const due = normalizeDue(value);
  return due ? parseLocalDateTime(due, timeZone, 17) : null;
}

export async function applyPlan(ctx: ToolContext, input: PlanApplyInput) {
  const rawTasks = Array.isArray(input.tasks) ? input.tasks.slice(0, MAX_PLAN_TASKS) : [];
  type Clean = { title: string; notes: string; priority: number; estimateMinutes: number | null; dueKey: string | null; dueAt: Date | null; subtasks: Array<{ title: string; estimateMinutes: number | null }>; block: { start: Date; end: Date } | null };
  const cleaned: Clean[] = [];
  for (const item of rawTasks) {
    const task = (item ?? {}) as Record<string, unknown>;
    const title = str(task.title, 160);
    if (!title) continue;
    const blockRecord = (task.block ?? null) as { start?: unknown; end?: unknown } | null;
    let block: Clean["block"] = null;
    if (blockRecord) {
      const start = parseLocalDateTime(blockRecord.start, ctx.timeZone, 9);
      const end = parseLocalDateTime(blockRecord.end, ctx.timeZone, 10);
      if (start && end && end > start && end.getTime() - start.getTime() <= 12 * 3_600_000) block = { start, end };
    }
    cleaned.push({
      title,
      notes: str(task.notes, 300),
      priority: [1, 2, 3].includes(Number(task.priority)) ? Number(task.priority) : 2,
      estimateMinutes: clampEstimate(task.estimateMinutes),
      dueKey: normalizeDue(task.due),
      dueAt: dueToDate(task.due, ctx.timeZone),
      subtasks: (Array.isArray(task.subtasks) ? task.subtasks : [])
        .slice(0, MAX_PLAN_SUBTASKS)
        .map((sub) => {
          const record = (sub ?? {}) as Record<string, unknown>;
          return { title: str(record.title, 160), estimateMinutes: clampEstimate(record.estimateMinutes) };
        })
        .filter((sub) => sub.title),
      block,
    });
  }
  if (!cleaned.length) throw new PlanError("Keep at least one task to add the plan.");

  // The draft's blocks were found a while ago and may have been edited: check each one
  // against the calendar as it is now and the deadline. A block that clashes is moved to the
  // next free time before its due date; one that can't fit is left off, never booked late.
  const now = input.now ?? new Date();
  const deadline = normalizeDue(input.deadline);
  const deadlineEnd = deadline ? dueMoment(deadline, ctx.timeZone) : null;
  const moved: string[] = [];
  const dropped: string[] = [];
  {
    const blocks = cleaned.filter((task) => task.block).map((task) => task.block!);
    const windowStart = new Date(Math.min(now.getTime(), ...blocks.map((block) => block.start.getTime())));
    const windowEnd = new Date(Math.max(now.getTime() + MAX_HORIZON_DAYS * 86_400_000, ...blocks.map((block) => block.end.getTime())));
    const events = blocks.length
      ? await prisma.calendarEvent.findMany({
          where: { userId: ctx.userId, deletedAt: null, allDay: false, startsAt: { lte: windowEnd } },
          select: { startsAt: true, endsAt: true, recurrence: true, recurrenceUntil: true },
        })
      : [];
    const busy = expandBusy(events, windowStart, windowEnd);
    const placed: Array<{ start: Date; end: Date }> = [];
    const minutesByDay = new Map<string, number>();
    for (const task of cleaned) {
      if (!task.block) continue;
      const block = task.block;
      const limit = new Date(Math.min(
        task.dueAt && task.dueKey ? dueMoment(task.dueKey, ctx.timeZone).getTime() : Infinity,
        deadlineEnd?.getTime() ?? Infinity
      ));
      const clashes = [...busy, ...placed].some((other) => block.start < other.end && block.end > other.start);
      const late = block.end > limit;
      const past = block.start < new Date(now.getTime() - 5 * 60_000);
      if (clashes || late || past) {
        const minutes = Math.round((block.end.getTime() - block.start.getTime()) / 60_000);
        const slot = await slotBefore(ctx, {
          now,
          after: now,
          limit: new Date(Math.min(limit.getTime(), now.getTime() + MAX_HORIZON_DAYS * 86_400_000)),
          minutes: Math.min(Math.max(minutes, 30), MAX_BLOCK_MINUTES),
          reserved: placed.map((item) => ({ start: item.start, end: new Date(item.end.getTime() + BREAK_MINUTES * 60_000) })),
          minutesByDay,
        });
        if (!slot) {
          task.block = null;
          dropped.push(task.title);
          continue;
        }
        task.block = { start: slot.start, end: slot.end };
        moved.push(task.title);
      }
      placed.push(task.block);
      const day = localDateString(task.block.start, ctx.timeZone);
      minutesByDay.set(day, (minutesByDay.get(day) ?? 0) + Math.round((task.block.end.getTime() - task.block.start.getTime()) / 60_000));
    }
  }

  const taskIds: string[] = [];
  const eventIds: string[] = [];
  let parentId: string | null = null;
  let parentTitle: string | null = null;
  let skipped: string[] = [];
  try {
    if (input.parent && "id" in input.parent) {
      const existing = await prisma.planTask.findFirst({
        where: { id: input.parent.id, userId: ctx.userId, projectId: ctx.projectId, deletedAt: null },
        select: { id: true, title: true },
      });
      if (!existing) throw new PlanError("That goal is no longer in this project.", 404);
      parentId = existing.id;
      parentTitle = existing.title;
    } else if (input.parent && "title" in input.parent) {
      const title = str(input.parent.title, 160);
      if (!title) throw new PlanError("Name the goal first.");
      const created = await createTask(ctx.userId, ctx.projectId, {
        title,
        description: input.parent.notes ? input.parent.notes.slice(0, 2000) : undefined,
        dueAt: dueToDate(input.parent.due, ctx.timeZone),
      }, "user");
      taskIds.push(created.id);
      parentId = created.id;
      parentTitle = created.title;
    }
    const unbooked: string[] = [];
    for (const task of cleaned) {
      // Planning a goal: each step is a session on the calendar for that goal. A step with no
      // time found isn't added (there is nothing to check off), and is reported instead.
      let goalId = parentId;
      if (!goalId) {
        // Planning a project: each item is a goal; its steps go in the goal's notes.
        const steps = task.subtasks.map((sub) => `- ${sub.title}`).join("\n");
        const goal = await createTask(ctx.userId, ctx.projectId, {
          title: task.title,
          description: [task.notes, steps ? `Steps:\n${steps}` : ""].filter(Boolean).join("\n\n").slice(0, 2000) || undefined,
          priority: task.priority,
          dueAt: task.dueAt,
          estimateMinutes: task.estimateMinutes,
        }, "ai");
        taskIds.push(goal.id);
        goalId = goal.id;
      }
      if (!task.block) {
        if (parentId) unbooked.push(task.title);
        continue;
      }
      const event = await prisma.calendarEvent.create({
        data: {
          userId: ctx.userId,
          projectId: ctx.projectId,
          title: task.title,
          description: [task.notes, parentTitle ? `Session for your goal "${parentTitle}".` : "Session from your Mate-E plan."].filter(Boolean).join("\n\n").slice(0, 2000),
          startsAt: task.block.start,
          endsAt: task.block.end,
          timezone: ctx.timeZone,
          taskId: goalId,
        },
        select: { id: true },
      });
      eventIds.push(event.id);
    }
    skipped = unbooked.filter((item) => !dropped.includes(item));
  } catch (error) {
    // Leave nothing half-applied.
    const removedAt = new Date();
    if (eventIds.length) await prisma.calendarEvent.updateMany({ where: { id: { in: eventIds } }, data: { deletedAt: removedAt } }).catch(() => undefined);
    if (taskIds.length) await prisma.planTask.updateMany({ where: { id: { in: taskIds } }, data: { deletedAt: removedAt } }).catch(() => undefined);
    if (error instanceof TaskError) throw new PlanError(error.message);
    throw error;
  }

  if (!taskIds.length && !eventIds.length) throw new PlanError("Nothing to add yet: give the steps a time on your calendar first.");

  const topLevel = cleaned.length;
  const goalCount = parentId ? 0 : topLevel;
  const title = str(input.title, 80) || "your plan";
  const sessionsText = `${eventIds.length} session${eventIds.length === 1 ? "" : "s"}`;
  const quote = (titles: string[]) => titles.map((item) => `"${item}"`).join(", ");
  const notes = [
    moved.length ? `moved ${quote(moved)} to the next free time before ${moved.length === 1 ? "it's" : "they're"} due, since the chosen time clashed or was too late` : "",
    dropped.length ? `couldn't book ${quote(dropped)}: no free time before ${dropped.length === 1 ? "it's" : "they're"} due` : "",
    skipped.length ? `skipped ${quote(skipped)}: no time chosen` : "",
  ].filter(Boolean).join("; ");
  const summary = (parentId
    ? `Planned "${parentTitle}": ${sessionsText} on your calendar`
    : `Added "${title}": ${goalCount} goal${goalCount === 1 ? "" : "s"}${eventIds.length ? `, ${sessionsText}` : ""}`) + (notes ? ` (${notes})` : "");

  const runId = typeof input.runId === "string" && input.runId
    ? (await prisma.aiRun.findFirst({ where: { id: input.runId, userId: ctx.userId }, select: { id: true } }))?.id ?? null
    : null;
  const action = await prisma.assistantAction.create({
    data: {
      userId: ctx.userId,
      projectId: ctx.projectId,
      runId,
      tool: "apply_plan",
      summary: summary.slice(0, 300),
      args: { title, taskCount: topLevel, parentTaskId: parentId } as Prisma.InputJsonValue,
      before: Prisma.JsonNull,
      after: { taskIds, eventIds, createdProjectId: input.createdProjectId ?? null } as Prisma.InputJsonValue,
      status: "APPLIED",
    },
    select: { id: true },
  });
  if (runId) void markAiRunAccepted(runId, true);
  runAfterResponse(() => track(ctx.userId, "ai_output_accepted", { projectId: ctx.projectId, properties: { tool: "apply_plan", tasks: taskIds.length, blocks: eventIds.length } }));

  return { actionId: action.id, summary, moved, dropped, taskCount: taskIds.length, blockCount: eventIds.length, parentTaskId: parentId };
}

