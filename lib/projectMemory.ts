import { prisma } from "@/lib/db";
import { memoryCutoff } from "@/lib/entitlements";
import { callLLMResult } from "@/lib/aiClient";
import { runAfterResponse } from "@/lib/analytics";

/**
 * Project memory upkeep (build guide, Feature 2).
 *
 * - extractMemories: after an accepted AI action or a task completion, a cheap model call
 *   asks "did this change a decision, fact, preference or blocker?" and saves 0-3 items.
 * - refreshProjectSummary: rewrites the rolling ~150-word project summary from the old
 *   summary plus new memory items and task changes. Runs when 10 new items have piled up,
 *   nightly for projects with activity, or when the user asks.
 * - buildWelcomeBack: a three-line recap for a project untouched for a week or more.
 *
 * Background calls are logged in ai_runs with trigger "monitor", which the daily limits
 * do not count.
 */

export const MEMORY_KINDS = ["decision", "fact", "preference", "blocker"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];
export const MAX_MEMORY_LENGTH = 280;
const SUMMARY_REFRESH_AFTER_ITEMS = 10;
const MEMORY_MODEL = process.env.MEMORY_MODEL || undefined;

export function isMemoryKind(value: unknown): value is MemoryKind {
  return typeof value === "string" && (MEMORY_KINDS as readonly string[]).includes(value);
}

export function cleanMemoryContent(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, MAX_MEMORY_LENGTH);
}

/** Lowercase words only, for spotting an item that repeats one already saved. */
function normalize(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

export function isDuplicateMemory(content: string, existing: string[]) {
  const candidate = normalize(content);
  if (!candidate) return true;
  const words = new Set(candidate.split(" "));
  return existing.some((item) => {
    const other = normalize(item);
    if (!other) return false;
    if (other === candidate || other.includes(candidate) || candidate.includes(other)) return true;
    const otherWords = new Set(other.split(" "));
    const shared = [...words].filter((word) => otherWords.has(word)).length;
    return shared / Math.max(words.size, otherWords.size) >= 0.8;
  });
}

function parseJsonObject(content: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const EXTRACTION_PROMPT = `You maintain a project's long-term memory for a planning assistant.
You get the project, what is already remembered, and something that just happened.
Decide whether it changed a durable decision, fact, preference or blocker that will matter in later sessions.

Rules:
- Return 0 to 3 items. Most events change nothing: return {"items": []} then.
- Only durable information: a choice made, a fact about the project or the user's situation, how the user likes to work, or something blocking progress.
- Never save routine progress ("completed task X"), plans already captured as tasks, or anything already remembered.
- Each item is one short, self-contained sentence about a single point, under 200 characters. Split separate points into separate items.
- Temporary situations (being sick this week, a one-off delay) are blockers for this project, never about_user.
- Lasting ways the person works (hours available, days they won't work, tools they use) are preferences with about_user true.
  Example: "I'm traveling until Monday, and from now on I only work mornings" gives two items: a blocker "User is traveling until Monday." and a preference with about_user true "User only works in the mornings."
- kind is one of: decision, fact, preference, blocker. Use "about_user": true only for preferences or facts about the person that apply to every project.

Return JSON: {"items": [{"kind": "...", "content": "...", "about_user": false}]}`;

export type MemoryEvent = {
  userId: string;
  projectId: string;
  /** Plain-text description of what happened. */
  text: string;
  /** Where it came from: "assistant:<actionId>", "task:<taskId>", ... */
  sourceRef: string;
};

/** Run extraction after the response is sent; never throws. */
export function extractMemoriesInBackground(event: MemoryEvent) {
  runAfterResponse(() => extractMemories(event).catch((error) => {
    console.warn("[memory] extraction failed:", error instanceof Error ? error.message : error);
  }));
}

export async function extractMemories(event: MemoryEvent) {
  const [project, existing] = await Promise.all([
    prisma.workspaceProject.findFirst({
      where: { id: event.projectId, userId: event.userId, deletedAt: null },
      select: { title: true, goal: true },
    }),
    prisma.projectMemory.findMany({
      where: { userId: event.userId, deletedAt: null, OR: [{ projectId: event.projectId }, { projectId: null }] },
      orderBy: { createdAt: "desc" },
      take: 40,
      select: { content: true },
    }),
  ]);
  if (!project) return [];

  const remembered = existing.map((item) => item.content);
  const result = await callLLMResult(
    [
      { role: "system", content: EXTRACTION_PROMPT },
      {
        role: "user",
        content: [
          `Project: ${project.title}${project.goal ? `\nGoal: ${project.goal}` : ""}`,
          `Already remembered:\n${remembered.length ? remembered.slice(0, 25).map((item) => `- ${item}`).join("\n") : "(nothing yet)"}`,
          `What just happened:\n${event.text.slice(0, 3000)}`,
        ].join("\n\n"),
      },
    ],
    400,
    0.1,
    {
      responseFormat: { type: "json_object" },
      timeoutMs: 30_000,
      model: MEMORY_MODEL,
      run: { feature: "memory_extraction", trigger: "monitor", userId: event.userId, projectId: event.projectId },
    }
  );
  if (!result.ok) return [];

  const parsed = parseJsonObject(result.content);
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
  const toSave: Array<{ kind: MemoryKind; content: string; projectId: string | null }> = [];
  for (const raw of rawItems.slice(0, 3)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const content = cleanMemoryContent(item.content);
    if (!isMemoryKind(item.kind) || content.length < 8) continue;
    if (isDuplicateMemory(content, [...remembered, ...toSave.map((saved) => saved.content)])) continue;
    toSave.push({ kind: item.kind, content, projectId: item.about_user === true ? null : event.projectId });
  }
  if (!toSave.length) return [];

  await prisma.projectMemory.createMany({
    data: toSave.map((item) => ({ ...item, userId: event.userId, sourceRef: event.sourceRef.slice(0, 200) })),
  });
  await refreshSummaryIfDue(event.userId, event.projectId);
  return toSave;
}

/** Refresh the summary once SUMMARY_REFRESH_AFTER_ITEMS new memories exist since the last one. */
export async function refreshSummaryIfDue(userId: string, projectId: string) {
  const project = await prisma.workspaceProject.findFirst({
    where: { id: projectId, userId, deletedAt: null },
    select: { summaryUpdatedAt: true },
  });
  if (!project) return false;
  const fresh = await prisma.projectMemory.count({
    where: {
      userId,
      deletedAt: null,
      OR: [{ projectId }, { projectId: null }],
      ...(project.summaryUpdatedAt ? { createdAt: { gt: project.summaryUpdatedAt } } : {}),
    },
  });
  if (fresh < SUMMARY_REFRESH_AFTER_ITEMS) return false;
  return Boolean(await refreshProjectSummary(userId, projectId, "monitor"));
}

const SUMMARY_PROMPT = `You keep a rolling summary of one project for a planning assistant that reads it before every conversation.
Write about 150 words (never more than 180) of plain prose, no headings or lists, covering: what the project is and its goal, where it stands now, key decisions and constraints, what is blocking it, and what comes next.
Start from the previous summary, update it with the new information, and drop anything no longer true. Do not invent anything that is not in the input.
Return JSON: {"summary": "..."}`;

/** Rewrite projects.summary. Returns the new summary, or null when there is nothing to summarize or the call failed. */
export async function refreshProjectSummary(userId: string, projectId: string, trigger: "chat" | "schedule" | "monitor" = "schedule") {
  const project = await prisma.workspaceProject.findFirst({
    where: { id: projectId, userId, deletedAt: null },
    select: { title: true, goal: true, targetDate: true, summary: true, summaryUpdatedAt: true },
  });
  if (!project) return null;

  const since = project.summaryUpdatedAt ?? new Date(0);
  const recent = new Date(Math.max(since.getTime(), Date.now() - 30 * 86_400_000));
  const cutoff = await memoryCutoff(userId);
  const [memories, openTasks, doneTasks] = await Promise.all([
    prisma.projectMemory.findMany({
      where: { userId, deletedAt: null, OR: [{ projectId }, { projectId: null }], ...(cutoff ? { createdAt: { gte: cutoff } } : {}) },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { kind: true, content: true, createdAt: true },
    }),
    prisma.planTask.findMany({
      where: { userId, projectId, deletedAt: null, status: { not: "DONE" } },
      orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { position: "asc" }],
      take: 25,
      select: { title: true, status: true, dueAt: true, priority: true },
    }),
    prisma.planTask.findMany({
      where: { userId, projectId, deletedAt: null, status: "DONE", completedAt: { gte: recent } },
      orderBy: { completedAt: "desc" },
      take: 20,
      select: { title: true, completedAt: true },
    }),
  ]);
  if (!project.summary && !memories.length && !openTasks.length && !doneTasks.length && !project.goal) return null;

  const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : "");
  const input = [
    `Today: ${day(new Date())}`,
    `Project: ${project.title}`,
    project.goal ? `Goal: ${project.goal}` : "",
    project.targetDate ? `Target date: ${day(project.targetDate)}` : "",
    `Previous summary: ${project.summary || "(none yet)"}`,
    memories.length
      ? `Remembered (newest first; items after ${day(since)} are new):\n${memories.map((item) => `- ${day(item.createdAt)} ${item.kind}: ${item.content}`).join("\n")}`
      : "",
    openTasks.length
      ? `Open tasks:\n${openTasks.map((task) => `- ${task.title} (${task.status.toLowerCase()}${task.dueAt ? `, due ${day(task.dueAt)}` : ""}${task.priority === 1 ? ", high priority" : ""})`).join("\n")}`
      : "Open tasks: none",
    doneTasks.length ? `Completed recently:\n${doneTasks.map((task) => `- ${day(task.completedAt)} ${task.title}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");

  const result = await callLLMResult(
    [
      { role: "system", content: SUMMARY_PROMPT },
      { role: "user", content: input.slice(0, 12_000) },
    ],
    500,
    0.2,
    {
      responseFormat: { type: "json_object" },
      timeoutMs: 45_000,
      model: MEMORY_MODEL,
      run: { feature: "project_summary", trigger, userId, projectId },
    }
  );
  if (!result.ok) return null;
  const summary = typeof parseJsonObject(result.content)?.summary === "string"
    ? String(parseJsonObject(result.content)?.summary).replace(/\s+/g, " ").trim().slice(0, 1400)
    : "";
  if (!summary) return null;

  await prisma.workspaceProject.update({ where: { id: projectId }, data: { summary, summaryUpdatedAt: new Date() } });
  return summary;
}

/** Projects with task or memory activity since their summary was last written (for the nightly job). */
export async function projectsNeedingSummary(limit = 40) {
  const since = new Date(Date.now() - 2 * 86_400_000);
  const candidates = await prisma.workspaceProject.findMany({
    where: {
      deletedAt: null,
      OR: [
        { tasks: { some: { updatedAt: { gte: since } } } },
        { memories: { some: { createdAt: { gte: since }, deletedAt: null } } },
      ],
    },
    select: { id: true, userId: true, summaryUpdatedAt: true, updatedAt: true },
    take: limit * 3,
  });

  const due: Array<{ id: string; userId: string }> = [];
  for (const project of candidates) {
    if (due.length >= limit) break;
    const after = project.summaryUpdatedAt ?? new Date(0);
    const [taskChanges, memoryChanges] = await Promise.all([
      prisma.planTask.count({ where: { projectId: project.id, updatedAt: { gt: after } } }),
      prisma.projectMemory.count({ where: { projectId: project.id, createdAt: { gt: after }, deletedAt: null } }),
    ]);
    if (taskChanges + memoryChanges > 0) due.push({ id: project.id, userId: project.userId });
  }
  return due;
}

export const WELCOME_BACK_AFTER_DAYS = 7;

/** When the user last did anything in the project (tasks, events, memory, assistant), or null. */
export async function lastProjectActivity(userId: string, projectId: string) {
  const [task, event, memory, action] = await Promise.all([
    prisma.planTask.findFirst({ where: { userId, projectId }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
    prisma.calendarEvent.findFirst({ where: { userId, projectId }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
    prisma.projectMemory.findFirst({ where: { userId, projectId }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
    prisma.assistantAction.findFirst({ where: { userId, projectId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
  ]);
  const times = [task?.updatedAt, event?.updatedAt, memory?.updatedAt, action?.createdAt]
    .filter((value): value is Date => value instanceof Date)
    .map((value) => value.getTime());
  return times.length ? new Date(Math.max(...times)) : null;
}

const WELCOME_BACK_PROMPT = `The user is opening a project they have not touched for a while. Write a three-line recap so they can pick up where they left off:
1. Where things stand: the project's current state and progress toward its goal. Do not mention changes here (one sentence).
2. What changed since they were last here, or "Nothing has changed since you left." if nothing did (one sentence).
3. The next step: one concrete action, preferably the most urgent open task (one sentence).
Use only the information given. Plain sentences, no labels, no markdown.
Return JSON: {"lines": ["...", "...", "..."]}`;

/** Three-line "welcome back" recap for a project untouched since `since`. */
export async function buildWelcomeBack(userId: string, projectId: string, since: Date) {
  const cutoff = await memoryCutoff(userId);
  const [project, memories, openTasks, doneSince, addedSince, upcoming] = await Promise.all([
    prisma.workspaceProject.findFirst({
      where: { id: projectId, userId, deletedAt: null },
      select: { title: true, goal: true, targetDate: true, summary: true },
    }),
    prisma.projectMemory.findMany({
      where: { userId, deletedAt: null, projectId, ...(cutoff ? { createdAt: { gte: cutoff } } : {}) },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: { kind: true, content: true },
    }),
    prisma.planTask.findMany({
      where: { userId, projectId, deletedAt: null, status: { not: "DONE" } },
      orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { priority: "asc" }, { position: "asc" }],
      take: 12,
      select: { title: true, status: true, dueAt: true, priority: true },
    }),
    prisma.planTask.findMany({
      where: { userId, projectId, deletedAt: null, status: "DONE", completedAt: { gte: since } },
      take: 10,
      select: { title: true },
    }),
    prisma.planTask.findMany({
      where: { userId, projectId, deletedAt: null, createdAt: { gte: since } },
      take: 10,
      select: { title: true },
    }),
    prisma.calendarEvent.findMany({
      where: { userId, projectId, deletedAt: null, startsAt: { gte: new Date() } },
      orderBy: { startsAt: "asc" },
      take: 3,
      select: { title: true, startsAt: true },
    }),
  ]);
  if (!project) return null;
  if (!project.summary && !project.goal && !openTasks.length && !memories.length) return null;

  const now = new Date();
  const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : "");
  const input = [
    `Today: ${day(now)}. Last visit: ${day(since)}.`,
    `Project: ${project.title}`,
    project.goal ? `Goal: ${project.goal}` : "",
    project.targetDate ? `Target date: ${day(project.targetDate)}` : "",
    project.summary ? `Summary: ${project.summary}` : "",
    memories.length ? `Remembered:\n${memories.map((item) => `- ${item.kind}: ${item.content}`).join("\n")}` : "",
    openTasks.length
      ? `Open tasks:\n${openTasks.map((task) => `- ${task.title}${task.dueAt ? ` (due ${day(task.dueAt)}${task.dueAt < now ? ", overdue" : ""})` : ""}${task.status === "DOING" ? " (in progress)" : ""}`).join("\n")}`
      : "Open tasks: none",
    `Since the last visit: ${doneSince.length} task(s) completed${doneSince.length ? ` (${doneSince.map((task) => task.title).join("; ")})` : ""}, ${addedSince.length} task(s) added${addedSince.length ? ` (${addedSince.map((task) => task.title).join("; ")})` : ""}.`,
    upcoming.length ? `Coming up: ${upcoming.map((event) => `${event.title} on ${day(event.startsAt)}`).join("; ")}` : "",
  ].filter(Boolean).join("\n\n");

  const result = await callLLMResult(
    [
      { role: "system", content: WELCOME_BACK_PROMPT },
      { role: "user", content: input.slice(0, 8_000) },
    ],
    300,
    0.3,
    {
      responseFormat: { type: "json_object" },
      timeoutMs: 30_000,
      model: MEMORY_MODEL,
      run: { feature: "welcome_back", trigger: "monitor", userId, projectId },
    }
  );
  if (!result.ok) return null;
  const lines = parseJsonObject(result.content)?.lines;
  if (!Array.isArray(lines)) return null;
  const clean = lines
    .map((line) => (typeof line === "string" ? line.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "").replace(/\*\*/g, "").trim() : ""))
    .filter(Boolean)
    .slice(0, 3);
  return clean.length ? clean : null;
}
