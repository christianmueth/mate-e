import { prisma } from "@/lib/db";
import { createProject, getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { assertCanCreateProject, EntitlementError } from "@/lib/entitlements";

export class PlanProjectError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/**
 * The project a plan is built for or saved to: an existing project of the user's
 * (projectId), a new one (newProjectTitle), or the active project when neither is given.
 * A new project is created only when `allowCreate` is set (on save, never on preview).
 */
export async function resolvePlanProject(
  userId: string,
  body: Record<string, unknown>,
  options: { allowCreate: boolean; goal?: string | null; targetDate?: Date | null }
) {
  const newTitle = typeof body.newProjectTitle === "string" ? body.newProjectTitle.trim().slice(0, 160) : "";
  if (newTitle) {
    if (!options.allowCreate) return { project: await getActiveWorkspaceProject(userId), created: false, isNew: true };
    try {
      await assertCanCreateProject(userId);
    } catch (error) {
      if (error instanceof EntitlementError) throw new PlanProjectError(error.message, error.status);
      throw error;
    }
    const project = await createProject(userId, { title: newTitle, goal: options.goal ?? null, targetDate: options.targetDate ?? null, activate: false });
    return { project, created: true, isNew: true };
  }
  const projectId = typeof body.projectId === "string" ? body.projectId : "";
  if (projectId) {
    const project = await prisma.workspaceProject.findFirst({
      where: { id: projectId, userId, deletedAt: null },
      select: { id: true, title: true },
    });
    if (!project) throw new PlanProjectError("That project no longer exists. Pick another one.", 404);
    return { project, created: false, isNew: false };
  }
  return { project: await getActiveWorkspaceProject(userId), created: false, isNew: false };
}
