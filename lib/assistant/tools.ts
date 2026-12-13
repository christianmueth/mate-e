import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { ToolDefinition } from "@/lib/aiClient";
import { DEFAULT_AVAILABILITY, expandBusy, localDaysBetween, sanitizeAvailability } from "@/lib/calendarPlanner";
import { completeTask, createTask, deleteTask, getTask, TaskError, taskSelect, updateTask, type TaskRecord } from "@/lib/tasks";
import { formatLocal, parseLocalDateTime, zonedTimeToUtc } from "@/lib/assistant/time";

/**
 * The central assistant's tools. Each one is a JSON schema the model sees plus a server
 * function. Tools come in three kinds (build guide, "Foundation"):
 *   read         — runs immediately, nothing is logged
 *   write        — applied immediately, logged to AssistantAction with before/after, undoable
 *   consequential — saved as PROPOSED and only applied when the user approves (deletes)
 */

export type ToolContext = {
  userId: string;
  projectId: string;
  projectTitle: string;
  timeZone: string;
  /** Email for event reminders, when known. */
  email: string | null;
};

export type ToolKind = "read" | "write" | "consequential";

export type ToolOutcome =
  | { kind: "read"; result: unknown }
  | { kind: "applied"; result: unknown; summary: string; before: unknown; after: unknown }
  | { kind: "proposed"; summary: string };

type Args = Record<string, unknown>;

type ToolSpec = {
  kind: ToolKind;
  definition: ToolDefinition["function"];
  run: (ctx: ToolContext, args: Args) => Promise<ToolOutcome>;
  /** For consequential tools: what approving does. */
  apply?: (ctx: ToolContext, args: Args) => Promise<{ result: unknown; summary: string; before: unknown; after: unknown }>;
  /** Reverse an applied action from its stored before/after. */
  undo?: (ctx: ToolContext, before: unknown, after: unknown) => Promise<void>;
};

export class ToolInputError extends Error {}

// ---------------------------------------------------------------------------
// Helpers

const str = (value: unknown, max = 2000) => (typeof value === "string" ? value.trim().slice(0, max) : "");

function requiredId(args: Args, key: string) {
  const id = str(args[key], 120);
  if (!id) throw new ToolInputError(`${key} is required.`);
  return id;
}

function localDate(ctx: ToolContext, value: unknown, label: string, defaultHour = 17) {
  if (value === null || value === "") return null;
  if (value === undefined) return undefined;
  const parsed = parseLocalDateTime(value, ctx.timeZone, defaultHour);
  if (!parsed) throw new ToolInputError(`${label} must be a date like 2026-12-18 or 2026-12-18T17:00.`);
  return parsed;
}

/** Compact task shape for the model: local times, short field names. */
function taskForModel(task: TaskRecord, ctx: ToolContext) {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    priority: task.priority,
    due: task.dueAt ? formatLocal(task.dueAt, ctx.timeZone) : null,
    ...(task.estimateMinutes ? { estimate_minutes: task.estimateMinutes } : {}),
    ...(task.recurrenceRule ? { recurrence: task.recurrenceRule } : {}),
    ...(task.parentId ? { parent_task_id: task.parentId } : {}),
    ...(task.dependsOnId ? { depends_on: task.dependsOnId } : {}),
    ...(task.description ? { notes: task.description.slice(0, 200) } : {}),
  };
}

async function ownedTask(ctx: ToolContext, taskId: string) {
  const task = await getTask(ctx.userId, taskId);
  if (!task || task.projectId !== ctx.projectId) throw new ToolInputError(`Task ${taskId} was not found in ${ctx.projectTitle}.`);
  return task;
}

const eventSelect = { id: true, title: true, startsAt: true, endsAt: true, taskId: true, reminderMinutes: true } as const;
type EventRecord = Prisma.CalendarEventGetPayload<{ select: typeof eventSelect }>;

function eventForModel(event: EventRecord, ctx: ToolContext) {
  return {
    id: event.id,
    title: event.title,
    start: formatLocal(event.startsAt, ctx.timeZone),
    end: formatLocal(event.endsAt, ctx.timeZone),
    ...(event.taskId ? { task_id: event.taskId } : {}),
    ...(event.reminderMinutes ? { reminder_minutes: event.reminderMinutes } : {}),
  };
}

async function ownedEvent(ctx: ToolContext, eventId: string) {
  const event = await prisma.calendarEvent.findFirst({ where: { id: eventId, userId: ctx.userId, deletedAt: null }, select: eventSelect });
  if (!event) throw new ToolInputError(`Event ${eventId} was not found.`);
  return event;
}

function wrapTaskError(error: unknown): never {
  if (error instanceof TaskError) throw new ToolInputError(error.message);
  throw error;
}

const TASK_FIELDS = ["title", "description", "status", "priority", "dueAt", "estimateMinutes", "recurrenceRule", "parentId", "dependsOnId", "position", "completedAt"] as const;

function taskSnapshot(task: TaskRecord) {
  const snapshot: Record<string, unknown> = { id: task.id };
  for (const field of TASK_FIELDS) snapshot[field] = task[field] instanceof Date ? (task[field] as Date).toISOString() : task[field];
  return snapshot;
}

function snapshotToData(snapshot: Record<string, unknown>) {
  const data: Record<string, unknown> = {};
  for (const field of TASK_FIELDS) {
    if (!(field in snapshot)) continue;
    const value = snapshot[field];
    data[field] = (field === "dueAt" || field === "completedAt") && typeof value === "string" ? new Date(value) : value;
  }
  return data as Prisma.PlanTaskUncheckedUpdateInput;
}

export type TaskSuggestion = { title: string; due: string | null };

/** Up to 5 suggestions with a title, a due date only when it is YYYY-MM-DD, no duplicates. */
export function cleanSuggestions(value: unknown): TaskSuggestion[] {
  const seen = new Set<string>();
  const out: TaskSuggestion[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    const record = (item ?? {}) as { title?: unknown; due?: unknown };
    const title = str(record.title, 160).replace(/\s+/g, " ");
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const due = str(record.due, 10);
    out.push({ title, due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null });
    if (out.length === 5) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tools

const tools: Record<string, ToolSpec> = {
  list_tasks: {
    kind: "read",
    definition: {
      name: "list_tasks",
      description: "List tasks in the current project. Use filters to find tasks due in a range. Times are local to the user.",
      parameters: {
        type: "object",
        properties: {
          status: { type: "string", enum: ["TODO", "DOING", "WAITING", "DONE"], description: "Only tasks with this status." },
          due_from: { type: "string", description: "Only tasks due at or after this local date/time." },
          due_to: { type: "string", description: "Only tasks due at or before this local date/time. A bare date includes the whole day." },
          include_done: { type: "boolean", description: "Include completed tasks (default false)." },
        },
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const dueFrom = localDate(ctx, args.due_from, "due_from", 0);
      const dueTo = typeof args.due_to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.due_to.trim())
        ? parseLocalDateTime(`${args.due_to.trim()}T23:59`, ctx.timeZone)
        : localDate(ctx, args.due_to, "due_to");
      const status = str(args.status, 10).toUpperCase();
      const tasks = await prisma.planTask.findMany({
        where: {
          userId: ctx.userId,
          projectId: ctx.projectId,
          deletedAt: null,
          ...(status ? { status } : args.include_done ? {} : { status: { not: "DONE" } }),
          ...(dueFrom || dueTo ? { dueAt: { ...(dueFrom ? { gte: dueFrom } : {}), ...(dueTo ? { lte: dueTo } : {}) } } : {}),
        },
        orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { position: "asc" }],
        take: 60,
        select: taskSelect,
      });
      return { kind: "read", result: { count: tasks.length, tasks: tasks.map((task) => taskForModel(task, ctx)) } };
    },
  },

  create_task: {
    kind: "write",
    definition: {
      name: "create_task",
      description: "Create a task in the current project. Use concrete, verb-first titles a person can finish in one sitting.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          notes: { type: "string" },
          priority: { type: "integer", enum: [1, 2, 3], description: "1 high, 2 normal, 3 low." },
          due: { type: "string", description: "Local due date or date-time, e.g. 2026-12-18 or 2026-12-18T09:00." },
          estimate_minutes: { type: "integer" },
          recurrence_rule: { type: "string", description: "RRULE for repeating tasks, e.g. FREQ=WEEKLY;BYDAY=FR." },
          parent_task_id: { type: "string", description: "Make this a subtask of another task." },
          depends_on: { type: "string", description: "Task id that must be finished first." },
        },
        required: ["title"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const task = await createTask(ctx.userId, ctx.projectId, {
        title: args.title,
        description: args.notes,
        priority: args.priority,
        dueAt: localDate(ctx, args.due, "due"),
        estimateMinutes: args.estimate_minutes,
        recurrenceRule: args.recurrence_rule,
        parentId: args.parent_task_id,
        dependsOnId: args.depends_on,
      }, "ai").catch(wrapTaskError);
      const due = task.dueAt ? ` (due ${formatLocal(task.dueAt, ctx.timeZone).replace("T", " ")})` : "";
      return {
        kind: "applied",
        result: { created: taskForModel(task, ctx) },
        summary: `Created task "${task.title}"${due}`,
        before: null,
        after: { taskId: task.id },
      };
    },
    async undo(ctx, _before, after) {
      const taskId = (after as { taskId?: string } | null)?.taskId;
      if (taskId) await deleteTask(ctx.userId, taskId).catch(() => undefined);
    },
  },

  update_tasks: {
    kind: "write",
    definition: {
      name: "update_tasks",
      description: "Change one or more tasks at once (reschedule, rename, reprioritize, change status). Use this for bulk moves like 'move everything due Friday to next week'. Set status DONE only via complete_task.",
      parameters: {
        type: "object",
        properties: {
          updates: {
            type: "array",
            maxItems: 50,
            items: {
              type: "object",
              properties: {
                task_id: { type: "string" },
                title: { type: "string" },
                notes: { type: "string" },
                priority: { type: "integer", enum: [1, 2, 3] },
                due: { type: ["string", "null"], description: "New local due date/time, or null to clear." },
                status: { type: "string", enum: ["TODO", "DOING", "WAITING"] },
                estimate_minutes: { type: ["integer", "null"] },
              },
              required: ["task_id"],
              additionalProperties: false,
            },
          },
        },
        required: ["updates"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const updates = Array.isArray(args.updates) ? (args.updates as Args[]).slice(0, 50) : [];
      if (!updates.length) throw new ToolInputError("updates must list at least one task.");
      // Validate everything first so a bad entry does not leave a half-applied batch.
      const prepared = [] as Array<{ task: TaskRecord; input: Record<string, unknown> }>;
      for (const update of updates) {
        const task = await ownedTask(ctx, requiredId(update, "task_id"));
        const input: Record<string, unknown> = {};
        if (update.title !== undefined) input.title = update.title;
        if (update.notes !== undefined) input.description = update.notes;
        if (update.priority !== undefined) input.priority = update.priority;
        if (update.due !== undefined) input.dueAt = localDate(ctx, update.due, "due");
        if (update.status !== undefined) {
          if (String(update.status).toUpperCase() === "DONE") throw new ToolInputError("Use complete_task to mark a task done.");
          input.status = update.status;
        }
        if (update.estimate_minutes !== undefined) input.estimateMinutes = update.estimate_minutes;
        prepared.push({ task, input });
      }
      const before: Record<string, unknown>[] = [];
      const changed: TaskRecord[] = [];
      for (const { task, input } of prepared) {
        before.push(taskSnapshot(task));
        const { task: updated } = await updateTask(ctx.userId, task.id, input).catch(wrapTaskError);
        changed.push(updated);
      }
      const names = changed.slice(0, 3).map((task) => `"${task.title}"`).join(", ");
      return {
        kind: "applied",
        result: { updated: changed.map((task) => taskForModel(task, ctx)) },
        summary: changed.length === 1 ? `Updated ${names}` : `Updated ${changed.length} tasks (${names}${changed.length > 3 ? ", …" : ""})`,
        before,
        after: changed.map(taskSnapshot),
      };
    },
    async undo(ctx, before) {
      for (const snapshot of (before as Record<string, unknown>[]) ?? []) {
        await prisma.planTask.updateMany({ where: { id: String(snapshot.id), userId: ctx.userId }, data: snapshotToData(snapshot) as Prisma.PlanTaskUncheckedUpdateManyInput });
      }
    },
  },

  complete_task: {
    kind: "write",
    definition: {
      name: "complete_task",
      description: "Mark a task done. A repeating task automatically gets its next instance.",
      parameters: { type: "object", properties: { task_id: { type: "string" } }, required: ["task_id"], additionalProperties: false },
    },
    async run(ctx, args) {
      const task = await ownedTask(ctx, requiredId(args, "task_id"));
      const { task: done, next } = await completeTask(ctx.userId, task.id).catch(wrapTaskError);
      return {
        kind: "applied",
        result: { completed: taskForModel(done, ctx), ...(next ? { next_instance: taskForModel(next, ctx) } : {}) },
        summary: `Completed "${done.title}"${next?.dueAt ? `; next one due ${formatLocal(next.dueAt, ctx.timeZone).slice(0, 10)}` : ""}`,
        before: taskSnapshot(task),
        after: { taskId: done.id, nextTaskId: next?.id ?? null },
      };
    },
    async undo(ctx, before, after) {
      const snapshot = before as Record<string, unknown>;
      await prisma.planTask.updateMany({ where: { id: String(snapshot.id), userId: ctx.userId }, data: snapshotToData(snapshot) as Prisma.PlanTaskUncheckedUpdateManyInput });
      const nextTaskId = (after as { nextTaskId?: string | null } | null)?.nextTaskId;
      if (nextTaskId) await prisma.planTask.updateMany({ where: { id: nextTaskId, userId: ctx.userId }, data: { deletedAt: new Date() } });
    },
  },

  delete_task: {
    kind: "consequential",
    definition: {
      name: "delete_task",
      description: "Propose deleting a task (and its subtasks). The user must approve before it happens.",
      parameters: {
        type: "object",
        properties: { task_id: { type: "string" }, reason: { type: "string" } },
        required: ["task_id"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const task = await ownedTask(ctx, requiredId(args, "task_id"));
      return { kind: "proposed", summary: `Delete task "${task.title}"` };
    },
    async apply(ctx, args) {
      const task = await ownedTask(ctx, requiredId(args, "task_id"));
      const { deletedIds } = await deleteTask(ctx.userId, task.id).catch(wrapTaskError);
      return { result: { deleted: deletedIds.length }, summary: `Deleted task "${task.title}"`, before: { deletedIds }, after: null };
    },
    async undo(ctx, before) {
      const ids = (before as { deletedIds?: string[] } | null)?.deletedIds ?? [];
      if (ids.length) await prisma.planTask.updateMany({ where: { id: { in: ids }, userId: ctx.userId }, data: { deletedAt: null } });
    },
  },

  list_events: {
    kind: "read",
    definition: {
      name: "list_events",
      description: "List calendar events (all projects) between two local dates. Defaults to the next 7 days.",
      parameters: {
        type: "object",
        properties: { from: { type: "string" }, to: { type: "string" } },
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const from = localDate(ctx, args.from, "from", 0) ?? new Date();
      const to = localDate(ctx, args.to, "to", 23) ?? new Date(from.getTime() + 7 * 86_400_000);
      const events = await prisma.calendarEvent.findMany({
        where: { userId: ctx.userId, deletedAt: null, startsAt: { lte: to }, endsAt: { gte: from } },
        orderBy: { startsAt: "asc" },
        take: 80,
        select: eventSelect,
      });
      return { kind: "read", result: { count: events.length, events: events.map((event) => eventForModel(event, ctx)) } };
    },
  },

  find_free_time: {
    kind: "read",
    definition: {
      name: "find_free_time",
      description: "Find open slots within the user's working hours that do not overlap existing events.",
      parameters: {
        type: "object",
        properties: {
          duration_minutes: { type: "integer", description: "Length of each slot." },
          from: { type: "string", description: "Local date/time to start looking (default now)." },
          to: { type: "string", description: "Local date/time to stop looking (default 7 days later)." },
          count: { type: "integer", description: "How many slots to return (default 3, max 10)." },
        },
        required: ["duration_minutes"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const duration = Math.round(Number(args.duration_minutes));
      if (!Number.isFinite(duration) || duration < 5 || duration > 600) throw new ToolInputError("duration_minutes must be between 5 and 600.");
      const from = localDate(ctx, args.from, "from", 0) ?? new Date();
      const to = localDate(ctx, args.to, "to", 23) ?? new Date(from.getTime() + 7 * 86_400_000);
      const count = Math.min(10, Math.max(1, Math.round(Number(args.count) || 3)));
      const slots = await findFreeSlots(ctx, { from, to, durationMinutes: duration, count });
      return { kind: "read", result: { slots: slots.map((slot) => ({ start: formatLocal(slot.start, ctx.timeZone), end: formatLocal(slot.end, ctx.timeZone) })) } };
    },
  },

  create_event: {
    kind: "write",
    definition: {
      name: "create_event",
      description: "Add an event or time block to the calendar. Check find_free_time first to avoid overlaps. reminder_minutes sends an email reminder before it starts.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          start: { type: "string", description: "Local start date-time, e.g. 2026-12-14T09:00." },
          end: { type: "string", description: "Local end date-time." },
          task_id: { type: "string", description: "Link the block to a task." },
          reminder_minutes: { type: "integer", enum: [5, 15, 60, 1440] },
          notes: { type: "string" },
        },
        required: ["title", "start", "end"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const title = str(args.title, 160);
      if (!title) throw new ToolInputError("title is required.");
      const start = localDate(ctx, args.start, "start", 9);
      const end = localDate(ctx, args.end, "end", 10);
      if (!start || !end || end <= start) throw new ToolInputError("end must be after start.");
      const taskId = str(args.task_id, 120) || null;
      if (taskId) await ownedTask(ctx, taskId);
      const reminderMinutes = [5, 15, 60, 1440].includes(Number(args.reminder_minutes)) ? Number(args.reminder_minutes) : null;
      const conflicts = await overlappingEvents(ctx, start, end);
      const event = await prisma.calendarEvent.create({
        data: {
          userId: ctx.userId,
          projectId: ctx.projectId,
          title,
          description: str(args.notes) || null,
          startsAt: start,
          endsAt: end,
          timezone: ctx.timeZone,
          taskId,
          reminderMinutes: reminderMinutes && ctx.email ? reminderMinutes : null,
          reminderEmail: reminderMinutes && ctx.email ? ctx.email : null,
        },
        select: eventSelect,
      });
      return {
        kind: "applied",
        result: {
          created: eventForModel(event, ctx),
          ...(conflicts.length ? { warning: `Overlaps ${conflicts.map((c) => `"${c.title}"`).join(", ")}` } : {}),
          ...(reminderMinutes && !ctx.email ? { note: "No email on file, so no reminder was set." } : {}),
        },
        summary: `Added "${event.title}" on ${formatLocal(event.startsAt, ctx.timeZone).replace("T", " at ")}`,
        before: null,
        after: { eventId: event.id },
      };
    },
    async undo(ctx, _before, after) {
      const eventId = (after as { eventId?: string } | null)?.eventId;
      if (eventId) await prisma.calendarEvent.updateMany({ where: { id: eventId, userId: ctx.userId }, data: { deletedAt: new Date() } });
    },
  },

  move_event: {
    kind: "write",
    definition: {
      name: "move_event",
      description: "Move a calendar event to a new local start and end time.",
      parameters: {
        type: "object",
        properties: { event_id: { type: "string" }, start: { type: "string" }, end: { type: "string" } },
        required: ["event_id", "start", "end"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const event = await ownedEvent(ctx, requiredId(args, "event_id"));
      const start = localDate(ctx, args.start, "start", 9);
      const end = localDate(ctx, args.end, "end", 10);
      if (!start || !end || end <= start) throw new ToolInputError("end must be after start.");
      const updated = await prisma.calendarEvent.update({ where: { id: event.id }, data: { startsAt: start, endsAt: end, reminderSentAt: null }, select: eventSelect });
      return {
        kind: "applied",
        result: { moved: eventForModel(updated, ctx) },
        summary: `Moved "${event.title}" to ${formatLocal(start, ctx.timeZone).replace("T", " at ")}`,
        before: { eventId: event.id, startsAt: event.startsAt.toISOString(), endsAt: event.endsAt.toISOString() },
        after: { eventId: event.id, startsAt: start.toISOString(), endsAt: end.toISOString() },
      };
    },
    async undo(ctx, before) {
      const b = before as { eventId: string; startsAt: string; endsAt: string };
      await prisma.calendarEvent.updateMany({ where: { id: b.eventId, userId: ctx.userId }, data: { startsAt: new Date(b.startsAt), endsAt: new Date(b.endsAt), reminderSentAt: null } });
    },
  },

  delete_event: {
    kind: "consequential",
    definition: {
      name: "delete_event",
      description: "Propose deleting a calendar event. The user must approve before it happens.",
      parameters: { type: "object", properties: { event_id: { type: "string" } }, required: ["event_id"], additionalProperties: false },
    },
    async run(ctx, args) {
      const event = await ownedEvent(ctx, requiredId(args, "event_id"));
      return { kind: "proposed", summary: `Delete event "${event.title}" (${formatLocal(event.startsAt, ctx.timeZone).replace("T", " ")})` };
    },
    async apply(ctx, args) {
      const event = await ownedEvent(ctx, requiredId(args, "event_id"));
      await prisma.calendarEvent.update({ where: { id: event.id }, data: { deletedAt: new Date() } });
      return { result: { deleted: true }, summary: `Deleted event "${event.title}"`, before: { eventId: event.id }, after: null };
    },
    async undo(ctx, before) {
      const eventId = (before as { eventId?: string } | null)?.eventId;
      if (eventId) await prisma.calendarEvent.updateMany({ where: { id: eventId, userId: ctx.userId }, data: { deletedAt: null } });
    },
  },

  suggest_tasks: {
    kind: "read",
    definition: {
      name: "suggest_tasks",
      description: "Offer next-step tasks the user can add with one tap. Creates nothing. Use after brainstorming or giving advice, instead of create_task, unless the user asked you to add tasks.",
      parameters: {
        type: "object",
        properties: {
          tasks: {
            type: "array",
            maxItems: 5,
            items: {
              type: "object",
              properties: {
                title: { type: "string", description: "Verb-first, concrete, finishable in one sitting." },
                due: { type: "string", description: "Optional local due date YYYY-MM-DD." },
              },
              required: ["title"],
              additionalProperties: false,
            },
          },
        },
        required: ["tasks"],
        additionalProperties: false,
      },
    },
    async run(_ctx, args) {
      const suggestions = cleanSuggestions(args.tasks);
      if (!suggestions.length) throw new ToolInputError("Give at least one task with a title.");
      return { kind: "read", result: { status: "shown", suggestions, note: "Shown to the user as one-tap suggestions. Do not create them yourself or list them again in your reply." } };
    },
  },

  wait_on: {
    kind: "write",
    definition: {
      name: "wait_on",
      description: "Track that the user is waiting on someone for a task (sent a proposal, asked a question). Puts the task in Waiting; Mate-E brings it back with a drafted nudge after the wait. Mate-E never sends messages itself.",
      parameters: {
        type: "object",
        properties: {
          task_id: { type: "string", description: "The task they did, e.g. 'Send proposal'. Create it first if it does not exist." },
          contact_name: { type: "string" },
          contact_email: { type: "string" },
          channel: { type: "string", enum: ["email", "phone", "message", "other"] },
          wait_days: { type: "integer", description: "Days to wait before following up (default 3)." },
        },
        required: ["task_id", "contact_name"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const { createFollowUp, FollowUpError } = await import("@/lib/followUps");
      const task = await ownedTask(ctx, requiredId(args, "task_id"));
      try {
        const { followUp, before } = await createFollowUp(ctx.userId, {
          taskId: task.id,
          contactName: args.contact_name,
          contactEmail: args.contact_email,
          channel: args.channel,
          waitDays: args.wait_days ?? 3,
          via: "assistant",
        });
        return {
          kind: "applied",
          result: { follow_up_id: followUp.id, check_back: formatLocal(followUp.waitUntil, ctx.timeZone).slice(0, 10) },
          summary: `Waiting on ${followUp.contactName} for "${task.title}" until ${formatLocal(followUp.waitUntil, ctx.timeZone).slice(0, 10)}`,
          before: { taskId: task.id, ...before },
          after: { followUpId: followUp.id },
        };
      } catch (error) {
        if (error instanceof FollowUpError) throw new ToolInputError(error.message);
        throw error;
      }
    },
    async undo(ctx, before, after) {
      const record = (before ?? {}) as { taskId?: string; taskStatus?: string; existingId?: string | null };
      const followUpId = (after as { followUpId?: string } | null)?.followUpId;
      if (followUpId && !record.existingId) await prisma.followUp.updateMany({ where: { id: followUpId, userId: ctx.userId }, data: { deletedAt: new Date() } });
      if (record.taskId && record.taskStatus) await prisma.planTask.updateMany({ where: { id: record.taskId, userId: ctx.userId }, data: { status: record.taskStatus } });
    },
  },

  resolve_follow_up: {
    kind: "write",
    definition: {
      name: "resolve_follow_up",
      description: "Update a follow-up from the Waiting on list: replied (they answered; closes it and the task), nudge (the user nudged them; wait more days), or drop (stop waiting).",
      parameters: {
        type: "object",
        properties: {
          follow_up_id: { type: "string" },
          outcome: { type: "string", enum: ["replied", "nudge", "drop"] },
          wait_days: { type: "integer", description: "For nudge: days to wait again (default 3)." },
        },
        required: ["follow_up_id", "outcome"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const { resolveFollowUp, FollowUpError } = await import("@/lib/followUps");
      const outcome = ["replied", "nudge", "drop"].includes(String(args.outcome)) ? (String(args.outcome) as "replied" | "nudge" | "drop") : null;
      if (!outcome) throw new ToolInputError("outcome must be replied, nudge or drop.");
      try {
        const { followUp, before } = await resolveFollowUp(ctx.userId, requiredId(args, "follow_up_id"), outcome, Number(args.wait_days) || 3);
        const summary = outcome === "replied"
          ? `${followUp.contactName} replied about "${followUp.task.title}"`
          : outcome === "nudge"
            ? `Nudged ${followUp.contactName}; checking back ${formatLocal(followUp.waitUntil, ctx.timeZone).slice(0, 10)}`
            : `Stopped waiting on ${followUp.contactName}`;
        return { kind: "applied", result: { status: followUp.status }, summary, before: { followUpId: followUp.id, ...before }, after: null };
      } catch (error) {
        if (error instanceof FollowUpError) throw new ToolInputError(error.message);
        throw error;
      }
    },
    async undo(ctx, before) {
      const record = (before ?? {}) as { followUpId?: string };
      if (!record.followUpId) return;
      const { restoreFollowUp } = await import("@/lib/followUps");
      await restoreFollowUp(ctx.userId, record.followUpId, record as Record<string, string>);
    },
  },

  schedule_instruction: {
    kind: "write",
    definition: {
      name: "schedule_instruction",
      description: "Set up a recurring instruction Mate-E runs on its own, e.g. \"Every Friday at 4pm, summarize my progress\". Each run's result appears on the Do page and by email. Not for one-off reminders (use a task) or calendar events.",
      parameters: {
        type: "object",
        properties: {
          instruction: { type: "string", description: "What to do on each run, written as a request to Mate-E." },
          title: { type: "string", description: "Short label, under 6 words." },
          time: { type: "string", description: "Local time of day, HH:MM (24-hour)." },
          days: { type: "array", items: { type: "string", enum: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] }, description: "Days it runs. All seven for daily." },
          scope: { type: "string", enum: ["project", "all"], description: "project (default): about this project; all: across all projects." },
          email: { type: "boolean", description: "Email each result (default true)." },
        },
        required: ["instruction", "time", "days"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const { createCustomInstruction, InstructionError } = await import("@/lib/scheduledRuns");
      const { describeSchedule, formatSchedule, parseTimeOfDay } = await import("@/lib/schedule");
      const time = parseTimeOfDay(args.time);
      if (!time) throw new ToolInputError("time must be HH:MM, 24-hour.");
      const names = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
      const days = Array.isArray(args.days) ? [...new Set(args.days.map((day) => names.indexOf(String(day).slice(0, 3).toLowerCase())).filter((day) => day >= 0))] : [];
      if (!days.length) throw new ToolInputError("days must list at least one day.");
      const schedule = { ...time, days };
      try {
        const created = await createCustomInstruction({
          userId: ctx.userId,
          projectId: args.scope === "all" ? null : ctx.projectId,
          instruction: str(args.instruction, 1000),
          title: str(args.title, 80) || null,
          schedule: formatSchedule(schedule),
          timeZone: ctx.timeZone,
          emailEnabled: args.email !== false,
        });
        const when = describeSchedule(schedule);
        return {
          kind: "applied",
          result: { scheduled: created.id, when, first_run: created.nextRunAt ? formatLocal(created.nextRunAt, ctx.timeZone) : null },
          summary: `Scheduled "${created.title}": ${when}`,
          before: null,
          after: { instructionId: created.id },
        };
      } catch (error) {
        if (error instanceof InstructionError) throw new ToolInputError(error.message);
        throw error;
      }
    },
    async undo(ctx, _before, after) {
      const instructionId = (after as { instructionId?: string } | null)?.instructionId;
      if (instructionId) await prisma.scheduledInstruction.updateMany({ where: { id: instructionId, userId: ctx.userId }, data: { deletedAt: new Date(), enabled: false } });
    },
  },

  list_scheduled_instructions: {
    kind: "read",
    definition: {
      name: "list_scheduled_instructions",
      description: "List the user's scheduled instructions, including the morning briefing.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
    async run(ctx) {
      const { instructionForClient } = await import("@/lib/scheduledRuns");
      const items = await prisma.scheduledInstruction.findMany({ where: { userId: ctx.userId, deletedAt: null }, orderBy: { createdAt: "asc" } });
      return {
        kind: "read",
        result: items.map((item) => {
          const view = instructionForClient(item);
          return { id: view.id, kind: view.kind, title: view.title, instruction: view.instruction, when: view.description, enabled: view.enabled, email: view.emailEnabled };
        }),
      };
    },
  },

  cancel_scheduled_instruction: {
    kind: "write",
    definition: {
      name: "cancel_scheduled_instruction",
      description: "Stop a scheduled instruction. For the morning briefing this turns it off.",
      parameters: { type: "object", properties: { instruction_id: { type: "string" } }, required: ["instruction_id"], additionalProperties: false },
    },
    async run(ctx, args) {
      const instructionId = requiredId(args, "instruction_id");
      const item = await prisma.scheduledInstruction.findFirst({ where: { id: instructionId, userId: ctx.userId, deletedAt: null } });
      if (!item) throw new ToolInputError(`Scheduled instruction ${instructionId} was not found.`);
      const briefing = item.kind === "briefing";
      await prisma.scheduledInstruction.update({ where: { id: item.id }, data: briefing ? { enabled: false } : { enabled: false, deletedAt: new Date() } });
      return {
        kind: "applied",
        result: { stopped: item.id },
        summary: briefing ? "Turned off the morning briefing" : `Stopped "${item.title || item.instruction.slice(0, 60)}"`,
        before: { instructionId: item.id, enabled: item.enabled, briefing },
        after: null,
      };
    },
    async undo(ctx, before) {
      const record = (before ?? {}) as { instructionId?: string; enabled?: boolean };
      if (!record.instructionId) return;
      const item = await prisma.scheduledInstruction.findFirst({ where: { id: record.instructionId, userId: ctx.userId } });
      if (!item) return;
      const { nextRunAt } = await import("@/lib/schedule");
      await prisma.scheduledInstruction.update({
        where: { id: item.id },
        data: { deletedAt: null, enabled: record.enabled ?? true, nextRunAt: nextRunAt(item.schedule, item.timeZone, new Date()) },
      });
    },
  },

  list_goals: {
    kind: "read",
    definition: {
      name: "list_goals",
      description: "List the user's goals with progress computed from their linked projects: share of tasks done, tasks per week, days ahead or behind the target date, habit streaks.",
      parameters: { type: "object", properties: { include_closed: { type: "boolean", description: "Also list achieved and dropped goals." } }, additionalProperties: false },
    },
    async run(ctx, args) {
      const { describeProgress, listGoals } = await import("@/lib/goals");
      const goals = await listGoals(ctx.userId, { includeClosed: args.include_closed === true });
      return {
        kind: "read",
        result: goals.map((goal) => ({
          id: goal.id,
          title: goal.title,
          status: goal.status,
          ...(goal.why ? { why: goal.why } : {}),
          ...(goal.metric ? { measure: goal.metric } : {}),
          target: goal.targetDate ? goal.targetDate.slice(0, 10) : null,
          progress: describeProgress(goal.progress),
          tasks_done: `${goal.progress.done}/${goal.progress.total}`,
          per_week: goal.progress.perWeek,
          projects: goal.projects.map((project) => ({ id: project.id, title: project.title, current: project.id === ctx.projectId })),
          ...(goal.progress.habits.length ? { habits: goal.progress.habits.map((habit) => `${habit.title}: ${habit.streak} in a row`) } : {}),
        })),
      };
    },
  },

  create_goal: {
    kind: "write",
    definition: {
      name: "create_goal",
      description: "Create a goal: something the user wants to achieve, above projects, with a why, a target date and a measure. Its linked projects are its milestones; progress is measured from their tasks. Links the current project unless told otherwise. To break the goal into tasks, add tasks to the linked project.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "The goal, short and outcome-focused." },
          why: { type: "string", description: "Why it matters to the user, if they said." },
          target_date: { type: "string", description: "YYYY-MM-DD." },
          measure: { type: "string", description: "How success is measured, e.g. \"10 paying customers\"." },
          link_current_project: { type: "boolean", description: "Link the current project as a milestone (default true)." },
        },
        required: ["title"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const { createGoal, GoalError } = await import("@/lib/goals");
      try {
        const goal = await createGoal(
          ctx.userId,
          { title: args.title, why: args.why, targetDate: args.target_date, metric: args.measure, projectIds: args.link_current_project === false ? [] : [ctx.projectId] },
          ctx.timeZone
        );
        return {
          kind: "applied",
          result: { goal_id: goal.id, linked_project: args.link_current_project === false ? null : ctx.projectId },
          summary: `Set a goal: ${goal.title}`,
          before: null,
          after: { goalId: goal.id },
        };
      } catch (error) {
        if (error instanceof GoalError) throw new ToolInputError(error.message);
        throw error;
      }
    },
    async undo(ctx, _before, after) {
      const goalId = (after as { goalId?: string } | null)?.goalId;
      if (!goalId) return;
      await prisma.workspaceProject.updateMany({ where: { userId: ctx.userId, goalId }, data: { goalId: null } });
      await prisma.goal.updateMany({ where: { id: goalId, userId: ctx.userId }, data: { deletedAt: new Date() } });
    },
  },

  update_goal: {
    kind: "write",
    definition: {
      name: "update_goal",
      description: "Change a goal: rename it, change its why, target date or measure, or mark it achieved, dropped or active again.",
      parameters: {
        type: "object",
        properties: {
          goal_id: { type: "string" },
          title: { type: "string" },
          why: { type: "string" },
          target_date: { type: ["string", "null"], description: "YYYY-MM-DD, or null to clear." },
          measure: { type: "string" },
          status: { type: "string", enum: ["active", "achieved", "dropped"] },
        },
        required: ["goal_id"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const { GoalError, updateGoal } = await import("@/lib/goals");
      const goalId = requiredId(args, "goal_id");
      try {
        const { goal, before } = await updateGoal(ctx.userId, goalId, {
          title: args.title,
          why: args.why,
          targetDate: args.target_date,
          metric: args.measure,
          status: args.status,
        });
        const snapshot = (value: typeof before) => ({
          goalId,
          title: value.title,
          why: value.why,
          targetDate: value.targetDate?.toISOString() ?? null,
          metric: value.metric,
          status: value.status,
        });
        const summary = goal.status !== before.status
          ? goal.status === "ACHIEVED" ? `Marked achieved: ${goal.title}` : goal.status === "DROPPED" ? `Dropped goal: ${goal.title}` : `Reopened goal: ${goal.title}`
          : `Updated goal: ${goal.title}`;
        return { kind: "applied", result: { updated: goalId, status: goal.status }, summary, before: snapshot(before), after: snapshot(goal) };
      } catch (error) {
        if (error instanceof GoalError) throw new ToolInputError(error.message);
        throw error;
      }
    },
    async undo(ctx, before) {
      const record = (before ?? {}) as { goalId?: string; title?: string; why?: string | null; targetDate?: string | null; metric?: string | null; status?: string };
      if (!record.goalId) return;
      await prisma.goal.updateMany({
        where: { id: record.goalId, userId: ctx.userId },
        data: {
          title: record.title,
          why: record.why ?? null,
          targetDate: record.targetDate ? new Date(record.targetDate) : null,
          metric: record.metric ?? null,
          status: record.status,
        },
      });
    },
  },

  link_project_to_goal: {
    kind: "write",
    definition: {
      name: "link_project_to_goal",
      description: "Link the current project to a goal as one of its milestones (progress then counts this project's tasks), or unlink it with goal_id null.",
      parameters: {
        type: "object",
        properties: { goal_id: { type: ["string", "null"] } },
        required: ["goal_id"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const { GoalError, linkProjectToGoal } = await import("@/lib/goals");
      const goalId = args.goal_id === null ? null : requiredId(args, "goal_id");
      try {
        const { previousGoalId } = await linkProjectToGoal(ctx.userId, ctx.projectId, goalId);
        const goal = goalId ? await prisma.goal.findUnique({ where: { id: goalId }, select: { title: true } }) : null;
        return {
          kind: "applied",
          result: { project: ctx.projectId, goal_id: goalId },
          summary: goal ? `Linked ${ctx.projectTitle} to "${goal.title}"` : `Unlinked ${ctx.projectTitle} from its goal`,
          before: { projectId: ctx.projectId, goalId: previousGoalId },
          after: { projectId: ctx.projectId, goalId },
        };
      } catch (error) {
        if (error instanceof GoalError) throw new ToolInputError(error.message);
        throw error;
      }
    },
    async undo(ctx, before) {
      const record = (before ?? {}) as { projectId?: string; goalId?: string | null };
      if (!record.projectId) return;
      const goalId = record.goalId && (await prisma.goal.count({ where: { id: record.goalId, userId: ctx.userId, deletedAt: null } })) ? record.goalId : null;
      await prisma.workspaceProject.updateMany({ where: { id: record.projectId, userId: ctx.userId }, data: { goalId } });
    },
  },

  remember: {
    kind: "write",
    definition: {
      name: "remember",
      description: "Save something worth remembering about this project or the user: a decision, fact, preference or blocker. Keep it to one sentence. Do not save things already in tasks.",
      parameters: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["decision", "fact", "preference", "blocker"] },
          content: { type: "string" },
          about: { type: "string", enum: ["project", "user"], description: "project (default) or the user in general." },
        },
        required: ["kind", "content"],
        additionalProperties: false,
      },
    },
    async run(ctx, args) {
      const kind = ["decision", "fact", "preference", "blocker"].includes(String(args.kind)) ? String(args.kind) : "fact";
      const content = str(args.content, 500);
      if (!content) throw new ToolInputError("content is required.");
      const memory = await prisma.projectMemory.create({
        data: { userId: ctx.userId, projectId: args.about === "user" ? null : ctx.projectId, kind, content, sourceRef: "assistant" },
        select: { id: true },
      });
      return { kind: "applied", result: { remembered: memory.id }, summary: `Remembered (${kind}): ${content}`, before: null, after: { memoryId: memory.id } };
    },
    async undo(ctx, _before, after) {
      const memoryId = (after as { memoryId?: string } | null)?.memoryId;
      if (memoryId) await prisma.projectMemory.updateMany({ where: { id: memoryId, userId: ctx.userId }, data: { deletedAt: new Date() } });
    },
  },

  forget: {
    kind: "write",
    definition: {
      name: "forget",
      description: "Forget a remembered item that is wrong or out of date.",
      parameters: { type: "object", properties: { memory_id: { type: "string" } }, required: ["memory_id"], additionalProperties: false },
    },
    async run(ctx, args) {
      const memoryId = requiredId(args, "memory_id");
      const memory = await prisma.projectMemory.findFirst({ where: { id: memoryId, userId: ctx.userId, deletedAt: null }, select: { id: true, content: true } });
      if (!memory) throw new ToolInputError(`Memory ${memoryId} was not found.`);
      await prisma.projectMemory.update({ where: { id: memory.id }, data: { deletedAt: new Date() } });
      return { kind: "applied", result: { forgotten: memory.id }, summary: `Forgot: ${memory.content}`, before: { memoryId: memory.id }, after: null };
    },
    async undo(ctx, before) {
      const memoryId = (before as { memoryId?: string } | null)?.memoryId;
      if (memoryId) await prisma.projectMemory.updateMany({ where: { id: memoryId, userId: ctx.userId }, data: { deletedAt: null } });
    },
  },
};

export const TOOL_DEFINITIONS: ToolDefinition[] = Object.values(tools).map((tool) => ({ type: "function", function: tool.definition }));

/**
 * Actions recorded by features outside the chat (not offered to the model) that still
 * appear in the action log and can be undone.
 */
const internalTools: Record<string, ToolSpec> = {
  apply_plan: {
    kind: "write",
    definition: { name: "apply_plan", description: "Internal: tasks and time blocks added from a generated plan.", parameters: { type: "object" } },
    async run() {
      throw new ToolInputError("apply_plan is not callable.");
    },
    async undo(ctx, _before, after) {
      const record = (after ?? {}) as { taskIds?: unknown; eventIds?: unknown; createdProjectId?: unknown };
      const taskIds = Array.isArray(record.taskIds) ? record.taskIds.filter((id): id is string => typeof id === "string") : [];
      const eventIds = Array.isArray(record.eventIds) ? record.eventIds.filter((id): id is string => typeof id === "string") : [];
      const now = new Date();
      if (eventIds.length) {
        await prisma.calendarEvent.updateMany({ where: { id: { in: eventIds }, userId: ctx.userId, deletedAt: null }, data: { deletedAt: now } });
      }
      if (taskIds.length) {
        await prisma.planTask.updateMany({ where: { id: { in: taskIds }, userId: ctx.userId, deletedAt: null }, data: { deletedAt: now } });
      }
      // A project made by this plan goes too, unless something else was added to it since.
      const createdProjectId = typeof record.createdProjectId === "string" ? record.createdProjectId : null;
      if (createdProjectId) {
        const [tasksLeft, eventsLeft] = await Promise.all([
          prisma.planTask.count({ where: { projectId: createdProjectId, userId: ctx.userId, deletedAt: null } }),
          prisma.calendarEvent.count({ where: { projectId: createdProjectId, userId: ctx.userId, deletedAt: null } }),
        ]);
        if (!tasksLeft && !eventsLeft) {
          await prisma.workspaceProject.updateMany({ where: { id: createdProjectId, userId: ctx.userId, deletedAt: null }, data: { deletedAt: now } });
        }
      }
    },
  },
};

export function getTool(name: string) {
  if (Object.prototype.hasOwnProperty.call(tools, name)) return tools[name];
  return Object.prototype.hasOwnProperty.call(internalTools, name) ? internalTools[name] : null;
}

// ---------------------------------------------------------------------------
// Calendar helpers

async function overlappingEvents(ctx: ToolContext, start: Date, end: Date) {
  return prisma.calendarEvent.findMany({
    where: { userId: ctx.userId, deletedAt: null, startsAt: { lt: end }, endsAt: { gt: start }, recurrence: "NONE" },
    select: { id: true, title: true },
    take: 5,
  });
}

/**
 * Free slots inside working hours (CalendarAvailability, evaluated in the user's zone)
 * that overlap no event. Recurring events are expanded for the search window.
 */
export async function findFreeSlots(
  ctx: ToolContext,
  options: { from: Date; to: Date; durationMinutes: number; count: number; extraBusy?: Array<{ start: Date; end: Date }> }
) {
  const [availabilityRecord, events] = await Promise.all([
    prisma.calendarAvailability.findUnique({ where: { userId: ctx.userId } }),
    prisma.calendarEvent.findMany({
      // All-day events (holidays, out-of-office from Google) don't block working time.
      where: { userId: ctx.userId, deletedAt: null, allDay: false, startsAt: { lte: options.to } },
      select: { startsAt: true, endsAt: true, recurrence: true, recurrenceUntil: true },
    }),
  ]);
  const availability = availabilityRecord ? sanitizeAvailability(availabilityRecord) : DEFAULT_AVAILABILITY;
  const busy = [...expandBusy(events, options.from, options.to), ...(options.extraBusy ?? [])];
  const slots: Array<{ start: Date; end: Date }> = [];
  const stepMs = 30 * 60_000;
  const durationMs = options.durationMinutes * 60_000;

  for (const day of localDaysBetween(options.from, options.to, ctx.timeZone)) {
    if (slots.length >= options.count) break;
    if (!availability.workdays.includes(day.weekday)) continue;
    const dayStart = zonedTimeToUtc(day.year, day.month, day.day, Math.floor(availability.startMinutes / 60), availability.startMinutes % 60, ctx.timeZone);
    const dayEnd = zonedTimeToUtc(day.year, day.month, day.day, Math.floor(availability.endMinutes / 60), availability.endMinutes % 60, ctx.timeZone);
    let candidate = new Date(Math.max(dayStart.getTime(), Math.ceil(options.from.getTime() / stepMs) * stepMs));
    while (candidate.getTime() + durationMs <= Math.min(dayEnd.getTime(), options.to.getTime()) && slots.length < options.count) {
      const candidateEnd = new Date(candidate.getTime() + durationMs);
      const clash = busy.find((block) => candidate < block.end && candidateEnd > block.start);
      if (clash) {
        candidate = new Date(Math.ceil(clash.end.getTime() / stepMs) * stepMs);
        continue;
      }
      slots.push({ start: candidate, end: candidateEnd });
      candidate = candidateEnd;
    }
  }
  return slots;
}
