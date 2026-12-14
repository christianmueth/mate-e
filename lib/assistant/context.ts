import { prisma } from "@/lib/db";
import { formatLocal, describeNow } from "@/lib/assistant/time";
import { memoryCutoff } from "@/lib/entitlements";

const MAX_TASKS = 40;
const MAX_MEMORIES = 10;

/**
 * The assistant's context pack (build guide, Feature 2): a short, current picture of the
 * project assembled on every call instead of raw chat history. Includes ids so the model
 * can act on tasks and events without listing them first. Kept to roughly 2,000 tokens.
 */
export async function buildAssistantContext(userId: string, projectId: string, timeZone: string, now = new Date()) {
  const horizon = new Date(now.getTime() + 14 * 86_400_000);
  // The plan decides how far back memory reaches (Free: the last 7 days).
  const cutoff = await memoryCutoff(userId, now);
  const [project, tasks, events, memories, followUps] = await Promise.all([
    prisma.workspaceProject.findUnique({
      where: { id: projectId },
      select: { title: true, goal: true, targetDate: true, summary: true, goalRef: { select: { id: true, title: true, targetDate: true, status: true, deletedAt: true } } },
    }),
    prisma.planTask.findMany({
      where: { userId, projectId, deletedAt: null, status: { not: "DONE" } },
      orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { position: "asc" }],
      take: MAX_TASKS + 1,
      select: { id: true, title: true, status: true, priority: true, dueAt: true, estimateMinutes: true, parentId: true, dependsOnId: true, recurrenceRule: true },
    }),
    prisma.calendarEvent.findMany({
      where: { userId, deletedAt: null, startsAt: { gte: now, lte: horizon } },
      orderBy: { startsAt: "asc" },
      take: 15,
      select: { id: true, title: true, startsAt: true, endsAt: true, projectId: true },
    }),
    prisma.projectMemory.findMany({
      where: { userId, deletedAt: null, OR: [{ projectId }, { projectId: null }], ...(cutoff ? { createdAt: { gte: cutoff } } : {}) },
      orderBy: { createdAt: "desc" },
      take: MAX_MEMORIES,
      select: { id: true, kind: true, content: true, projectId: true },
    }),
    prisma.followUp.findMany({
      where: { userId, deletedAt: null, status: { in: ["WAITING", "DUE"] }, task: { projectId } },
      orderBy: { waitUntil: "asc" },
      take: 5,
      select: { id: true, contactName: true, waitUntil: true, status: true, task: { select: { id: true, title: true } } },
    }),
  ]);

  const local = (date: Date) => formatLocal(date, timeZone).replace("T", " ");
  const lines: string[] = [
    `Now: ${describeNow(now, timeZone)} (${timeZone})`,
    `Project: ${project?.title ?? "Untitled"}`,
  ];
  if (project?.goal) lines.push(`Goal: ${project.goal}`);
  if (project?.targetDate) lines.push(`Target date: ${local(project.targetDate).slice(0, 10)}`);
  if (project?.summary) lines.push(`Summary: ${project.summary}`);
  const linkedGoal = project?.goalRef && !project.goalRef.deletedAt ? project.goalRef : null;
  if (linkedGoal) {
    lines.push(`Serves goal [${linkedGoal.id}]: ${linkedGoal.title}${linkedGoal.targetDate ? ` (target ${linkedGoal.targetDate.toISOString().slice(0, 10)})` : ""}${linkedGoal.status !== "ACTIVE" ? ` — ${linkedGoal.status.toLowerCase()}` : ""}. Use list_goals for progress.`);
  }

  lines.push("", tasks.length ? `Open tasks${tasks.length > MAX_TASKS ? ` (first ${MAX_TASKS}; use list_tasks for more)` : ""}:` : "Open tasks: none yet.");
  for (const task of tasks.slice(0, MAX_TASKS)) {
    const bits = [
      task.status !== "TODO" ? task.status : null,
      task.priority === 1 ? "high priority" : task.priority === 3 ? "low priority" : null,
      task.dueAt ? `due ${local(task.dueAt)}${task.dueAt < now ? " OVERDUE" : ""}` : null,
      task.estimateMinutes ? `${task.estimateMinutes}m` : null,
      task.recurrenceRule ? `repeats ${task.recurrenceRule}` : null,
      task.parentId ? `subtask of ${task.parentId}` : null,
      task.dependsOnId ? `after ${task.dependsOnId}` : null,
    ].filter(Boolean);
    lines.push(`- [${task.id}] ${task.title}${bits.length ? ` (${bits.join(", ")})` : ""}`);
  }

  if (events.length) {
    lines.push("", "Calendar, next 14 days:");
    for (const event of events) {
      lines.push(`- [${event.id}] ${event.title}: ${local(event.startsAt)}–${local(event.endsAt).slice(11)}${event.projectId !== projectId ? " (other project)" : ""}`);
    }
  }

  if (followUps.length) {
    lines.push("", "Waiting on:");
    for (const followUp of followUps) {
      const due = followUp.waitUntil <= now;
      lines.push(`- [${followUp.id}] ${followUp.contactName} re "${followUp.task.title}" [task ${followUp.task.id}] (${due ? "follow-up DUE since" : "check back"} ${local(followUp.waitUntil).slice(0, 10)})`);
    }
  }

  if (memories.length) {
    lines.push("", "Remembered:");
    for (const memory of memories) lines.push(`- [${memory.id}] (${memory.kind}${memory.projectId ? "" : ", about the user"}) ${memory.content}`);
  }

  return { text: lines.join("\n"), projectTitle: project?.title ?? "Untitled" };
}
