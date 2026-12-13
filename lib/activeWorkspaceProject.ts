import { prisma } from "@/lib/db";
import { runAfterResponse, track } from "@/lib/analytics";
import { getLatestPersistedWorkspaceContext } from "@/lib/workspaceContextPersistence";
import type { WorkspaceContext } from "@/lib/workspaceContext";

export const DEFAULT_PROJECT_TITLE = "My project";

// Placeholder names that should never become a project's title. "Capture board" is the
// whiteboard's default board name; using it made the project and the board share a name.
const PLACEHOLDER_TITLE_PATTERN = /^(untitled|untitled workspace|untitled project|board|capture board|workspace project|new project)$/i;

const projectSelect = { id: true, title: true } as const;

export function isPlaceholderProjectTitle(title: string | null | undefined) {
  const value = (title || "").trim();
  return !value || PLACEHOLDER_TITLE_PATTERN.test(value);
}

export function deriveWorkspaceProjectTitle(context: WorkspaceContext | null) {
  const candidates = [
    context?.presentationReference?.title,
    context?.whiteboardReference?.workspaceGoal,
    context?.whiteboardReference?.boardName,
    context?.weakConcepts?.[0],
  ];

  for (const candidate of candidates) {
    const title = candidate?.trim();
    if (title && !isPlaceholderProjectTitle(title)) return title.slice(0, 160);
  }
  return null;
}

/**
 * The project the current screens operate on. Users can own many projects;
 * User.activeProjectId points at one. Falls back to the most recently updated
 * project, and creates a first project when the user has none.
 *
 * While a project still has a placeholder title, it is named from the workspace
 * context (whiteboard goal, presentation title). A title the user chose is kept.
 */
export async function getActiveWorkspaceProject(userId: string, context?: WorkspaceContext | null) {
  const active = await resolveActiveProject(userId);

  if (!active) {
    const contextTitle = deriveWorkspaceProjectTitle(await resolveContext(userId, context));
    return createFirstProject(userId, contextTitle || DEFAULT_PROJECT_TITLE);
  }

  if (!isPlaceholderProjectTitle(active.title)) return active;

  const contextTitle = deriveWorkspaceProjectTitle(await resolveContext(userId, context, active.id));
  const nextTitle = contextTitle || (active.title !== DEFAULT_PROJECT_TITLE ? DEFAULT_PROJECT_TITLE : null);
  if (!nextTitle || nextTitle === active.title) return active;

  return prisma.workspaceProject.update({ where: { id: active.id }, data: { title: nextTitle }, select: projectSelect });
}

async function resolveActiveProject(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { activeProject: { select: { ...projectSelect, deletedAt: true } } },
  });
  const pointed = user?.activeProject;
  if (pointed && !pointed.deletedAt) return { id: pointed.id, title: pointed.title };

  const fallback = await prisma.workspaceProject.findFirst({
    where: { userId, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    select: projectSelect,
  });
  if (fallback) {
    await prisma.user.update({ where: { id: userId }, data: { activeProjectId: fallback.id } }).catch(() => undefined);
  }
  return fallback;
}

// Several requests on a first visit can all find no project. A per-user transaction
// lock makes the first one create it and the rest reuse it.
async function createFirstProject(userId: string, title: string) {
  const { project, created } = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`first-project:${userId}`}))`;
    const existing = await tx.workspaceProject.findFirst({
      where: { userId, deletedAt: null },
      orderBy: { updatedAt: "desc" },
      select: projectSelect,
    });
    const project = existing ?? await tx.workspaceProject.create({ data: { userId, title }, select: projectSelect });
    await tx.user.update({ where: { id: userId }, data: { activeProjectId: project.id } });
    return { project, created: !existing };
  });
  if (created) runAfterResponse(() => track(userId, "project_created", { projectId: project.id }));
  return project;
}

async function resolveContext(userId: string, context: WorkspaceContext | null | undefined, projectId?: string) {
  if (context !== undefined) return context;
  return (await getLatestPersistedWorkspaceContext(userId, projectId).catch(() => ({ context: null }))).context;
}

export async function listProjects(userId: string) {
  const [projects, user] = await Promise.all([
    prisma.workspaceProject.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ updatedAt: "desc" }],
      select: {
        id: true,
        title: true,
        goal: true,
        targetDate: true,
        status: true,
        updatedAt: true,
        _count: { select: { tasks: { where: { deletedAt: null, status: { not: "DONE" } } } } },
      },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { activeProjectId: true } }),
  ]);
  return projects.map((project) => ({
    id: project.id,
    title: project.title,
    goal: project.goal,
    targetDate: project.targetDate,
    status: project.status,
    updatedAt: project.updatedAt,
    openTaskCount: project._count.tasks,
    active: project.id === user?.activeProjectId,
  }));
}

export async function createProject(
  userId: string,
  input: { title: string; goal?: string | null; targetDate?: Date | null; activate?: boolean }
) {
  const project = await prisma.workspaceProject.create({
    data: {
      userId,
      title: input.title.trim().slice(0, 160) || DEFAULT_PROJECT_TITLE,
      goal: input.goal?.trim().slice(0, 1000) || null,
      targetDate: input.targetDate ?? null,
    },
    select: projectSelect,
  });
  if (input.activate) {
    await prisma.user.update({ where: { id: userId }, data: { activeProjectId: project.id } });
  }
  // Time to first project is MIN(createdAt) of project_created per user.
  runAfterResponse(() => track(userId, "project_created", { projectId: project.id }));
  return project;
}

/** Make a project the active one. Returns null if it does not belong to the user. */
export async function setActiveProject(userId: string, projectId: string) {
  const project = await prisma.workspaceProject.findFirst({
    where: { id: projectId, userId, deletedAt: null },
    select: projectSelect,
  });
  if (!project) return null;
  await prisma.user.update({ where: { id: userId }, data: { activeProjectId: project.id } });
  return project;
}

/**
 * The user's first project. Data saved before multiple projects existed (old captures,
 * boards, chat) was assigned to it, and browser copies from that time belong to it too.
 */
export async function getFirstProjectId(userId: string) {
  const first = await prisma.workspaceProject.findFirst({
    where: { userId, deletedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  return first?.id ?? null;
}
