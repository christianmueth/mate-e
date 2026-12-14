import { prisma } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";

/** The requested project if the user owns it, else the active one when none was named. */
export async function resolveMemoryProject(userId: string, requested: unknown) {
  if (typeof requested === "string" && requested) {
    return prisma.workspaceProject.findFirst({
      where: { id: requested, userId, deletedAt: null },
      select: { id: true, title: true, summary: true, summaryUpdatedAt: true },
    });
  }
  const active = await getActiveWorkspaceProject(userId);
  return prisma.workspaceProject.findFirst({
    where: { id: active.id, userId },
    select: { id: true, title: true, summary: true, summaryUpdatedAt: true },
  });
}

export const memorySelect = { id: true, kind: true, content: true, projectId: true, sourceRef: true, createdAt: true, updatedAt: true } as const;

export function toMemoryItem(item: { id: string; kind: string; content: string; projectId: string | null; sourceRef: string | null; createdAt: Date; updatedAt: Date }) {
  return {
    id: item.id,
    kind: item.kind,
    content: item.content,
    aboutUser: item.projectId === null,
    source: item.sourceRef && /^https?:\/\//i.test(item.sourceRef) ? "web" : item.sourceRef?.split(":")[0] || "user",
    /** The web page a researched fact came from. */
    sourceUrl: item.sourceRef && /^https?:\/\//i.test(item.sourceRef) ? item.sourceRef : null,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}
