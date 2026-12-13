import { prisma } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import type { WorkspaceContext } from "@/lib/workspaceContext";

const MAX_TASKS = 12;
const MAX_EVENTS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ProjectContextPack = {
  projectId: string;
  projectTitle: string;
  text: string;
};

/**
 * Compact, plain-text picture of the user's active project for AI system prompts:
 * project name, open tasks (overdue, due soon, in progress first) and the next few
 * calendar events. This is the first slice of the build guide's build_context();
 * memory items and follow-ups join it once those tables exist.
 */
export async function buildProjectContext(
  userId: string,
  workspaceContext?: WorkspaceContext | null
): Promise<ProjectContextPack | null> {
  const project = await getActiveWorkspaceProject(userId, workspaceContext).catch(() => null);
  if (!project) return null;

  const now = new Date();
  const [tasks, events] = await Promise.all([
    prisma.planTask.findMany({
      where: { projectId: project.id, status: { not: "DONE" }, deletedAt: null },
      orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: 40,
      select: { title: true, status: true, dueAt: true, description: true },
    }),
    prisma.calendarEvent.findMany({
      where: { projectId: project.id, endsAt: { gte: now }, deletedAt: null },
      orderBy: { startsAt: "asc" },
      take: MAX_EVENTS,
      select: { title: true, startsAt: true },
    }),
  ]);

  const ranked = tasks
    .map((task) => ({ task, rank: rankTask(task, now) }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MAX_TASKS)
    .map(({ task }) => task);

  const lines: string[] = [`Project: ${project.title}`];

  if (ranked.length) {
    lines.push(`Open tasks (${tasks.length} total, most urgent first):`);
    for (const task of ranked) {
      const flags: string[] = [];
      if (task.status === "DOING") flags.push("in progress");
      if (task.status === "WAITING") flags.push("waiting on someone");
      if (task.dueAt) {
        const days = Math.floor((startOfDay(task.dueAt).getTime() - startOfDay(now).getTime()) / DAY_MS);
        flags.push(days < 0 ? `overdue by ${-days}d` : days === 0 ? "due today" : `due in ${days}d`);
      }
      lines.push(`- ${clip(task.title, 120)}${flags.length ? ` (${flags.join(", ")})` : ""}`);
    }
  } else {
    lines.push("Open tasks: none yet.");
  }

  if (events.length) {
    lines.push("Next calendar events:");
    for (const event of events) {
      lines.push(`- ${clip(event.title, 100)} on ${event.startsAt.toISOString().slice(0, 16).replace("T", " ")} UTC`);
    }
  }

  const notes = workspaceContext?.whiteboardReference;
  if (notes?.workspaceGoal) {
    lines.push(`Whiteboard goal: ${clip(notes.workspaceGoal, 160)}`);
  }

  return { projectId: project.id, projectTitle: project.title, text: lines.join("\n") };
}

function rankTask(task: { status: string; dueAt: Date | null }, now: Date) {
  // Lower is more urgent: overdue, due within 7 days, in progress, then everything else.
  const inProgress = task.status === "DOING";
  if (task.dueAt && task.dueAt.getTime() < startOfDay(now).getTime()) return 0;
  if (task.dueAt && task.dueAt.getTime() - now.getTime() <= 7 * DAY_MS) return 1;
  if (inProgress) return 2;
  return 3;
}

function startOfDay(date: Date) {
  const copy = new Date(date);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
}

function clip(value: string, max: number) {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
