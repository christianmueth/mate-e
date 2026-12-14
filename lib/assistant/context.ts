import { prisma } from "@/lib/db";
import { formatLocal, describeNow } from "@/lib/assistant/time";
import { memoryCutoff } from "@/lib/entitlements";
import { listProjectGoals } from "@/lib/projectGoals";

const MAX_TASKS = 40;
const MAX_MEMORIES = 10;

/**
 * The assistant's context pack (build guide, Feature 2): a short, current picture of the
 * project assembled on every call instead of raw chat history. Includes ids so the model
 * can act on goals (task rows) and events without listing them first. Kept to roughly 2,000 tokens.
 */
export async function buildAssistantContext(userId: string, projectId: string, timeZone: string, now = new Date()) {
  const horizon = new Date(now.getTime() + 14 * 86_400_000);
  // The plan decides how far back memory reaches (Free: the last 7 days).
  const cutoff = await memoryCutoff(userId, now);
  const [project, tasks, goalData, events, memories, followUps] = await Promise.all([
    prisma.workspaceProject.findUnique({ where: { id: projectId }, select: { title: true, goal: true, targetDate: true, summary: true } }),
    prisma.planTask.findMany({
      where: { userId, projectId, deletedAt: null, status: { not: "DONE" }, parentId: null },
      orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { position: "asc" }],
      take: MAX_TASKS + 1,
      select: { id: true, title: true, status: true, priority: true, dueAt: true, dependsOnId: true, recurrenceRule: true },
    }),
    listProjectGoals(userId, projectId, now),
    prisma.calendarEvent.findMany({
      where: { userId, deletedAt: null, startsAt: { gte: now, lte: horizon } },
      orderBy: { startsAt: "asc" },
      take: 15,
      select: { id: true, title: true, startsAt: true, endsAt: true, projectId: true, taskId: true },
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
      select: { id: true, contactName: true, waitUntil: true, status: true, replyKind: true, replyNote: true, task: { select: { id: true, title: true } } },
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

  const progressOf = new Map(goalData.goals.map((goal) => [goal.id, goal.progress]));
  lines.push("", tasks.length ? `Goals${tasks.length > MAX_TASKS ? ` (first ${MAX_TASKS}; use list_tasks for more)` : ""}:` : "Goals: none yet.");
  for (const task of tasks.slice(0, MAX_TASKS)) {
    const progress = progressOf.get(task.id);
    const bits = [
      task.status !== "TODO" ? task.status : null,
      task.priority === 1 ? "high priority" : task.priority === 3 ? "low priority" : null,
      task.dueAt ? `target ${local(task.dueAt)}${task.dueAt < now ? " PAST TARGET" : ""}` : null,
      progress ? (progress.planned ? `events ${progress.done}/${progress.planned} done${progress.missed ? `, ${progress.missed} missed` : ""}` : "no events yet") : null,
      progress?.next ? `next event ${local(new Date(progress.next.start))}` : null,
      progress && progress.streak >= 2 ? `habit streak ${progress.streak} in a row` : null,
      task.recurrenceRule ? `repeats ${task.recurrenceRule}` : null,
      task.dependsOnId ? `after ${task.dependsOnId}` : null,
    ].filter(Boolean);
    lines.push(`- [${task.id}] ${task.title}${bits.length ? ` (${bits.join(", ")})` : ""}`);
  }

  if (goalData.checkIns.length) {
    lines.push("", "Events not checked off yet (ask if they did them; use check_off_event):");
    for (const item of goalData.checkIns.slice(0, 6)) {
      lines.push(`- event [${item.eventId}] date ${item.date}: ${item.title} for "${item.goalTitle}"`);
    }
  }

  if (events.length) {
    lines.push("", "Calendar, next 14 days:");
    for (const event of events) {
      lines.push(`- [${event.id}] ${event.title}: ${local(event.startsAt)}–${local(event.endsAt).slice(11)}${event.taskId ? ` (event for goal ${event.taskId})` : ""}${event.projectId !== projectId ? " (other project)" : ""}`);
    }
  }

  if (followUps.length) {
    lines.push("", "Waiting on:");
    for (const followUp of followUps) {
      const due = followUp.waitUntil <= now;
      lines.push(`- [${followUp.id}] ${followUp.contactName} re "${followUp.task.title}" [goal ${followUp.task.id}] (${due ? "follow-up DUE since" : "check back"} ${local(followUp.waitUntil).slice(0, 10)})${followUp.replyNote ? ` — their last email (${followUp.replyKind === "auto_reply" ? "automatic reply" : "Gmail"}): ${followUp.replyNote}` : ""}`);
    }
  }

  if (memories.length) {
    lines.push("", "Remembered:");
    for (const memory of memories) lines.push(`- [${memory.id}] (${memory.kind}${memory.projectId ? "" : ", about the user"}) ${memory.content}`);
  }

  return { text: lines.join("\n"), projectTitle: project?.title ?? "Untitled" };
}
