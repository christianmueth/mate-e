import { prisma } from "@/lib/db";
import { runAfterResponse, trackOnce } from "@/lib/analytics";
import { getLatestPersistedWorkspaceContext } from "@/lib/workspaceContextPersistence";
import type { WorkspaceContext } from "@/lib/workspaceContext";

export const DEFAULT_PROJECT_TITLE = "My project";

// Placeholder names that should never become a project's title. "Capture board" is the
// whiteboard's default board name; using it made the project and the board share a name.
const PLACEHOLDER_TITLE_PATTERN = /^(untitled|untitled workspace|untitled project|board|capture board|workspace project|new project)$/i;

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

export async function getActiveWorkspaceProject(userId: string, context?: WorkspaceContext | null) {
  const resolvedContext = context === undefined
    ? (await getLatestPersistedWorkspaceContext(userId).catch(() => ({ context: null }))).context
    : context;
  const contextTitle = deriveWorkspaceProjectTitle(resolvedContext);

  const existing = await prisma.workspaceProject.findUnique({
    where: { userId },
    select: { id: true, title: true },
  });

  if (!existing) {
    // upsert, not create: two first-visit requests can race.
    const created = await prisma.workspaceProject.upsert({
      where: { userId },
      create: { userId, title: contextTitle || DEFAULT_PROJECT_TITLE },
      update: {},
      select: { id: true, title: true },
    });
    runAfterResponse(() => trackOnce(userId, "project_created", { projectId: created.id }));
    return created;
  }

  const nextTitle = contextTitle
    || (isPlaceholderProjectTitle(existing.title) && existing.title !== DEFAULT_PROJECT_TITLE ? DEFAULT_PROJECT_TITLE : null);

  if (!nextTitle || nextTitle === existing.title) return existing;

  return prisma.workspaceProject.update({
    where: { userId },
    data: { title: nextTitle },
    select: { id: true, title: true },
  });
}
