import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma, safeUpsertUser } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/plans/tasks?projectId= — open top-level tasks of one of the user's projects,
// for choosing which task to plan.
export async function GET(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const projectId = new URL(request.url).searchParams.get("projectId") || "";
    const project = projectId ? await prisma.workspaceProject.findFirst({ where: { id: projectId, userId: user.id, deletedAt: null }, select: { id: true } }) : null;
    if (!project) return NextResponse.json({ ok: false, error: "Project not found." }, { status: 404 });
    const tasks = await prisma.planTask.findMany({
      where: { userId: user.id, projectId: project.id, deletedAt: null, parentId: null, status: { not: "DONE" } },
      orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { position: "asc" }],
      take: 100,
      select: { id: true, title: true, dueAt: true, description: true, _count: { select: { subtasks: { where: { deletedAt: null } } } } },
    });
    return NextResponse.json({
      ok: true,
      tasks: tasks.map((task) => ({ id: task.id, title: task.title, dueAt: task.dueAt, hasNotes: Boolean(task.description), stepCount: task._count.subtasks })),
    });
  } catch (error) {
    console.error("[Plans] tasks failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load tasks." }, { status: 500 });
  }
}
