import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { PlanProjectError, resolvePlanProject } from "@/lib/planProject";
import { prisma } from "@/lib/db";
import { safeTimeZone } from "@/lib/assistant/time";
import { generatePlan, PlanError } from "@/lib/plans";
import { getTutorChatEntitlement } from "@/lib/subscriptionAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/plans — { objective, notes?, deadline?, timeZone, projectId? | newProjectTitle?,
// taskId? | newTask? } returns a plan proposal. With taskId (an open task in that project)
// or newTask (objective is the new task's name), the plan is that task's steps.
// Nothing is saved until the user applies it (POST /api/plans/apply).
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const entitlement = await getTutorChatEntitlement(clerkUserId);
    if (entitlement.locked) {
      return NextResponse.json({ ok: false, error: entitlement.message, code: "SUBSCRIPTION_REQUIRED" }, { status: 402 });
    }

    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const { project, isNew } = await resolvePlanProject(user.id, body, { allowCreate: false });
    let task: { title: string; notes: string | null; due: string | null; existingSteps: string[] } | null = null;
    if (typeof body.taskId === "string" && body.taskId && !isNew) {
      const existing = await prisma.planTask.findFirst({
        where: { id: body.taskId, userId: user.id, projectId: project.id, deletedAt: null },
        select: { title: true, description: true, dueAt: true, subtasks: { where: { deletedAt: null }, select: { title: true }, orderBy: { position: "asc" }, take: 20 } },
      });
      if (!existing) return NextResponse.json({ ok: false, error: "That task is no longer in this project." }, { status: 404 });
      const zone = safeTimeZone(body.timeZone);
      task = {
        title: existing.title,
        notes: existing.description,
        due: existing.dueAt ? new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(existing.dueAt) : null,
        existingSteps: existing.subtasks.map((sub) => sub.title),
      };
    } else if (body.newTask === true) {
      task = { title: typeof body.objective === "string" ? body.objective : "", notes: null, due: typeof body.deadline === "string" ? body.deadline : null, existingSteps: [] };
    }
    const plan = await generatePlan({
      userId: user.id,
      projectId: project.id,
      objective: task ? task.title : typeof body.objective === "string" ? body.objective : "",
      notes: typeof body.notes === "string" ? body.notes : "",
      deadline: typeof body.deadline === "string" ? body.deadline : null,
      timeZone: safeTimeZone(body.timeZone),
      newProjectTitle: isNew && typeof body.newProjectTitle === "string" ? body.newProjectTitle : null,
      task,
    });
    return NextResponse.json({ ok: true, plan });
  } catch (error) {
    if (error instanceof PlanProjectError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    if (error instanceof PlanError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Plans] generate failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to build a plan right now." }, { status: 500 });
  }
}
