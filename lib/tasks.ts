import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { runAfterResponse, track } from "@/lib/analytics";
import { currentStreak, nextOccurrence, parseRecurrenceRule, periodEnd } from "@/lib/recurrence";

/**
 * Task service: the single place tasks are created, changed and completed. API routes
 * use it now, and the central assistant's task tools will call the same functions, so
 * validation, soft-delete and recurrence behave the same everywhere.
 */

export const TASK_STATUSES = ["TODO", "DOING", "WAITING", "DONE"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskSource = "user" | "ai";

export const taskSelect = {
  id: true,
  projectId: true,
  parentId: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  dueAt: true,
  estimateMinutes: true,
  recurrenceRule: true,
  streak: true,
  dependsOnId: true,
  source: true,
  position: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.PlanTaskSelect;

export type TaskRecord = Prisma.PlanTaskGetPayload<{ select: typeof taskSelect }>;

export type TaskInput = {
  title?: unknown;
  description?: unknown;
  status?: unknown;
  priority?: unknown;
  dueAt?: unknown;
  estimateMinutes?: unknown;
  recurrenceRule?: unknown;
  parentId?: unknown;
  dependsOnId?: unknown;
  position?: unknown;
};

export class TaskError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** Validate untrusted input (request body or tool arguments) into Prisma data. */
export function parseTaskInput(input: TaskInput, { partial }: { partial: boolean }) {
  const data: {
    title?: string;
    description?: string | null;
    status?: TaskStatus;
    priority?: number;
    dueAt?: Date | null;
    estimateMinutes?: number | null;
    recurrenceRule?: string | null;
    parentId?: string | null;
    dependsOnId?: string | null;
    position?: number;
  } = {};

  if (input.title !== undefined || !partial) {
    const title = typeof input.title === "string" ? input.title.trim().slice(0, 160) : "";
    if (!title) throw new TaskError("A task title is required.");
    data.title = title;
  }
  if (input.description !== undefined) {
    data.description = typeof input.description === "string" ? input.description.trim().slice(0, 2000) || null : null;
  }
  if (input.status !== undefined) {
    const status = typeof input.status === "string" ? input.status.toUpperCase() : "";
    if (!(TASK_STATUSES as readonly string[]).includes(status)) throw new TaskError("Status must be TODO, DOING, WAITING or DONE.");
    data.status = status as TaskStatus;
  }
  if (input.priority !== undefined) {
    const priority = Number(input.priority);
    if (![1, 2, 3].includes(priority)) throw new TaskError("Priority must be 1 (high), 2 (normal) or 3 (low).");
    data.priority = priority;
  }
  if (input.dueAt !== undefined) {
    if (input.dueAt === null || input.dueAt === "") data.dueAt = null;
    else {
      const due = new Date(String(input.dueAt));
      if (Number.isNaN(due.getTime())) throw new TaskError("Due date is not a valid date.");
      data.dueAt = due;
    }
  }
  if (input.estimateMinutes !== undefined) {
    if (input.estimateMinutes === null || input.estimateMinutes === "") data.estimateMinutes = null;
    else {
      const minutes = Math.round(Number(input.estimateMinutes));
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 60 * 24 * 14) throw new TaskError("Estimate must be between 1 minute and 14 days.");
      data.estimateMinutes = minutes;
    }
  }
  if (input.recurrenceRule !== undefined) {
    if (input.recurrenceRule === null || input.recurrenceRule === "") data.recurrenceRule = null;
    else {
      const rule = String(input.recurrenceRule).trim().replace(/^RRULE:/i, "").toUpperCase();
      if (!parseRecurrenceRule(rule)) throw new TaskError("Recurrence must be an RRULE such as FREQ=WEEKLY;BYDAY=MO.");
      data.recurrenceRule = rule;
    }
  }
  if (input.parentId !== undefined) data.parentId = typeof input.parentId === "string" && input.parentId ? input.parentId : null;
  if (input.dependsOnId !== undefined) data.dependsOnId = typeof input.dependsOnId === "string" && input.dependsOnId ? input.dependsOnId : null;
  if (input.position !== undefined) {
    const position = Math.round(Number(input.position));
    if (!Number.isFinite(position)) throw new TaskError("Position must be a number.");
    data.position = position;
  }
  return data;
}

async function assertRelatedTasks(userId: string, projectId: string, taskId: string | null, data: { parentId?: string | null; dependsOnId?: string | null }) {
  for (const [field, relatedId] of [["parent", data.parentId], ["dependency", data.dependsOnId]] as const) {
    if (!relatedId) continue;
    if (relatedId === taskId) throw new TaskError(`A task cannot be its own ${field}.`);
    const related = await prisma.planTask.findFirst({ where: { id: relatedId, userId, projectId, deletedAt: null }, select: { id: true } });
    if (!related) throw new TaskError(`The ${field} task was not found in this project.`);
  }
}

/** A change that can alter a goal's plan (its date, status or what it waits on): Autopilot rechecks soon. */
function wakeAutopilotAfter(userId: string) {
  runAfterResponse(async () => {
    const { wakeAutopilot } = await import("@/lib/autopilot");
    await wakeAutopilot(userId);
  });
}

export async function listTasks(userId: string, projectId: string, options: { includeDone?: boolean } = {}) {
  const tasks = await prisma.planTask.findMany({
    where: { userId, projectId, deletedAt: null, ...(options.includeDone ? {} : { status: { not: "DONE" } }) },
    orderBy: [{ position: "asc" }, { dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    select: taskSelect,
  });
  // A habit that missed its period shows its streak as broken.
  const now = new Date();
  return tasks.map((task) => ({ ...task, streak: currentStreak(task, now) }));
}

export async function getTask(userId: string, taskId: string) {
  return prisma.planTask.findFirst({ where: { id: taskId, userId, deletedAt: null }, select: taskSelect });
}

export async function createTask(userId: string, projectId: string, input: TaskInput, source: TaskSource = "user") {
  const data = parseTaskInput(input, { partial: false });
  await assertRelatedTasks(userId, projectId, null, data);
  const last = await prisma.planTask.findFirst({
    where: { projectId, parentId: data.parentId ?? null, deletedAt: null },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  const task = await prisma.planTask.create({
    data: {
      ...data,
      title: data.title as string, // required by parseTaskInput when partial is false
      position: data.position ?? (last ? last.position + 1 : 0),
      completedAt: data.status === "DONE" ? new Date() : null,
      userId,
      projectId,
      source,
    },
    select: taskSelect,
  });
  runAfterResponse(() => track(userId, "task_created", { projectId, properties: { source, hasDueDate: Boolean(task.dueAt) } }));
  return task;
}

export async function updateTask(userId: string, taskId: string, input: TaskInput) {
  const existing = await getTask(userId, taskId);
  if (!existing) throw new TaskError("Task not found.", 404);
  const data = parseTaskInput(input, { partial: true });
  await assertRelatedTasks(userId, existing.projectId, taskId, data);

  if (data.status === "DONE" && existing.status !== "DONE") return completeTask(userId, taskId, data);

  const task = await prisma.planTask.update({
    where: { id: taskId },
    data: { ...data, ...(data.status && data.status !== "DONE" ? { completedAt: null } : {}) },
    select: taskSelect,
  });
  const planChanged =
    (data.status !== undefined && data.status !== existing.status) ||
    (data.dueAt !== undefined && (data.dueAt?.getTime() ?? null) !== (existing.dueAt?.getTime() ?? null)) ||
    (data.dependsOnId !== undefined && data.dependsOnId !== existing.dependsOnId);
  if (planChanged) wakeAutopilotAfter(userId);
  return { task, before: existing, next: null as TaskRecord | null };
}

/**
 * Mark a task done. A recurring task gets its next instance created, due on the
 * rule's next date after the current due date (or today).
 */
export async function completeTask(userId: string, taskId: string, extra: Prisma.PlanTaskUncheckedUpdateInput = {}) {
  const existing = await getTask(userId, taskId);
  if (!existing) throw new TaskError("Task not found.", 404);
  if (existing.status === "DONE") return { task: existing, before: existing, next: null as TaskRecord | null };

  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const task = await tx.planTask.update({
      where: { id: taskId },
      data: { ...extra, status: "DONE", completedAt: now },
      select: taskSelect,
    });

    let next: TaskRecord | null = null;
    const rule = existing.recurrenceRule ? parseRecurrenceRule(existing.recurrenceRule) : null;
    if (rule) {
      const nextDue = nextOccurrence(rule, existing.dueAt ?? now, now);
      // Habit streak: finished within its period continues it, late starts a new one.
      const onTime = !existing.dueAt || now < periodEnd(rule, existing.dueAt);
      const streak = onTime ? existing.streak + 1 : 1;
      if (nextDue) {
        next = await tx.planTask.create({
          data: {
            userId,
            projectId: existing.projectId,
            parentId: existing.parentId,
            title: existing.title,
            description: existing.description,
            priority: existing.priority,
            estimateMinutes: existing.estimateMinutes,
            recurrenceRule: existing.recurrenceRule,
            streak,
            source: existing.source,
            position: existing.position,
            dueAt: nextDue,
          },
          select: taskSelect,
        });
      }
    }
    // Finishing a task some other way ends any wait on it.
    await tx.followUp.updateMany({ where: { taskId, status: { in: ["WAITING", "DUE"] } }, data: { status: "CLOSED" } });
    return { task, next };
  });

  // Finishing it can unblock a goal that waited on it.
  wakeAutopilotAfter(userId);
  runAfterResponse(() => track(userId, "task_completed", {
    projectId: existing.projectId,
    properties: { source: existing.source, recurring: Boolean(existing.recurrenceRule), overdue: Boolean(existing.dueAt && existing.dueAt < now) },
  }));
  return { ...result, before: existing };
}

/** Soft delete a task and its subtasks; returns the deleted ids so the change can be undone. */
export async function deleteTask(userId: string, taskId: string) {
  const existing = await getTask(userId, taskId);
  if (!existing) throw new TaskError("Task not found.", 404);
  const ids = [taskId];
  for (let frontier = [taskId]; frontier.length; ) {
    const children = await prisma.planTask.findMany({ where: { parentId: { in: frontier }, deletedAt: null }, select: { id: true } });
    frontier = children.map((child) => child.id);
    ids.push(...frontier);
  }
  await prisma.planTask.updateMany({ where: { id: { in: ids }, userId }, data: { deletedAt: new Date() } });
  return { before: existing, deletedIds: ids };
}

/** Reorder tasks within a project: ids in their new order. */
export async function reorderTasks(userId: string, projectId: string, orderedIds: string[]) {
  const owned = await prisma.planTask.findMany({ where: { id: { in: orderedIds }, userId, projectId, deletedAt: null }, select: { id: true } });
  const ownedIds = new Set(owned.map((task) => task.id));
  const ids = orderedIds.filter((id) => ownedIds.has(id));
  await prisma.$transaction(ids.map((id, index) => prisma.planTask.update({ where: { id }, data: { position: index } })));
  return ids.length;
}
