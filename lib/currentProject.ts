import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import type { WorkspaceContext } from "@/lib/workspaceContext";
import { getLatestPersistedWorkspaceContext } from "@/lib/workspaceContextPersistence";
import { deriveWorkspaceProjectTitle, getActiveWorkspaceProject, getFirstProjectId } from "@/lib/activeWorkspaceProject";

export function deriveProjectName(context: WorkspaceContext | null) {
  return deriveWorkspaceProjectTitle(context) || "New project";
}

export async function getCurrentProjectFrame() {
  const authResult = await auth().catch(() => null);
  const clerkUserId = authResult?.userId ?? null;

  if (!clerkUserId) {
    return { projectId: null as string | null, isFirstProject: false, projectName: "New project", context: null };
  }

  const user = await safeUpsertUser(clerkUserId, { id: true }).catch(() => null);
  if (!user) {
    return { projectId: null as string | null, isFirstProject: false, projectName: "New project", context: null };
  }

  const project = await getActiveWorkspaceProject(user.id).catch(() => null);
  const latest = project
    ? await getLatestPersistedWorkspaceContext(user.id, project.id).catch(() => ({ context: null, savedAt: null, runId: null }))
    : { context: null };
  const firstProjectId = project ? await getFirstProjectId(user.id).catch(() => null) : null;
  return {
    projectId: project?.id ?? null,
    isFirstProject: Boolean(project && firstProjectId === project.id),
    projectName: project?.title || deriveProjectName(latest.context),
    context: latest.context,
  };
}