import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { Prisma } from "@prisma/client";
import { prisma, safeUpsertUser } from "@/lib/db";
import { parseLocalDateTime, safeTimeZone } from "@/lib/assistant/time";
import { createTask, TaskError } from "@/lib/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/assistant/suggestions — { turnId, indexes: number[], timeZone } adds suggested
// tasks from an assistant turn to that turn's project, and marks them added on the turn.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const body = (await request.json().catch(() => ({}))) as { turnId?: unknown; indexes?: unknown; timeZone?: unknown };
    const turnId = typeof body.turnId === "string" ? body.turnId : "";
    const indexes = Array.isArray(body.indexes) ? [...new Set(body.indexes.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < 5))] : [];
    if (!turnId || !indexes.length) return NextResponse.json({ ok: false, error: "Pick a suggestion to add." }, { status: 400 });
    const timeZone = safeTimeZone(body.timeZone);

    const turn = await prisma.reasoningRun.findFirst({
      where: { id: turnId, userId: user.id, mode: "tutor_chat", origin: "central_assistant" },
      select: { id: true, projectId: true, metadata: true },
    });
    const metadata = turn?.metadata && typeof turn.metadata === "object" && !Array.isArray(turn.metadata) ? (turn.metadata as Record<string, unknown>) : null;
    const suggestions = Array.isArray(metadata?.suggestions) ? (metadata!.suggestions as Array<{ title?: unknown; due?: unknown; taskId?: unknown }>).map((item) => ({ ...item })) : null;
    const projectId = turn?.projectId ?? (typeof metadata?.projectId === "string" ? metadata.projectId : null);
    if (!turn || !suggestions || !projectId) return NextResponse.json({ ok: false, error: "That suggestion is no longer available." }, { status: 404 });
    const project = await prisma.workspaceProject.findFirst({ where: { id: projectId, userId: user.id, deletedAt: null }, select: { id: true } });
    if (!project) return NextResponse.json({ ok: false, error: "That project no longer exists." }, { status: 404 });

    const added: Array<{ index: number; taskId: string }> = [];
    for (const index of indexes) {
      const item = suggestions[index];
      if (!item || typeof item.title !== "string" || typeof item.taskId === "string") continue;
      const dueAt = typeof item.due === "string" ? parseLocalDateTime(item.due, timeZone, 17) : null;
      const task = await createTask(user.id, project.id, { title: item.title, dueAt: dueAt ? dueAt.toISOString() : null }, "ai");
      item.taskId = task.id;
      added.push({ index, taskId: task.id });
    }
    if (added.length) {
      await prisma.reasoningRun.update({ where: { id: turn.id }, data: { metadata: { ...metadata, suggestions } as Prisma.InputJsonValue } });
    }
    return NextResponse.json({ ok: true, added });
  } catch (error) {
    if (error instanceof TaskError) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    console.error("[Assistant] add suggestion failed:", error);
    return NextResponse.json({ ok: false, error: "Couldn't add that task." }, { status: 500 });
  }
}
