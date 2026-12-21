import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma, safeUpsertUser } from "@/lib/db";
import { assignCaptureSlug, listCaptures, MAX_CAPTURE_NOTES, MAX_CAPTURE_TITLE, WORKSPACE_BRIEFING_CARD_QUESTION } from "@/lib/captures";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/captures?q= — the signed-in user's past captures, newest first.
export async function GET(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const query = new URL(request.url).searchParams.get("q") ?? "";
    const project = await getActiveWorkspaceProject(user.id);
    const captures = await listCaptures(user.id, { projectId: project.id, query });
    return NextResponse.json({ ok: true, captures });
  } catch (error) {
    console.error("[Captures] list failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load captures." }, { status: 500 });
  }
}

// POST /api/captures — { title, notes, projectId?, fromDo?, emailDraft?, followUpId? } saves a capture
// written elsewhere: the Do conversation handoff, or an email drafted on the Do page (emailDraft),
// which joins the project and goal of the follow-up it answers. Defaults to the active project.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const title = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, MAX_CAPTURE_TITLE) : "";
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    if (!title || !notes) return NextResponse.json({ ok: false, error: "Add a title and some text first." }, { status: 400 });
    if (notes.length > MAX_CAPTURE_NOTES) return NextResponse.json({ ok: false, error: "That capture is too long to save." }, { status: 413 });
    const emailDraft = body.emailDraft === true;
    let projectId: string;
    let taskId: string | null = null;
    if (emailDraft && typeof body.followUpId === "string" && body.followUpId) {
      const followUp = await prisma.followUp.findFirst({ where: { id: body.followUpId, userId: user.id, deletedAt: null }, select: { taskId: true, task: { select: { projectId: true } } } });
      if (!followUp) return NextResponse.json({ ok: false, error: "That follow-up no longer exists." }, { status: 404 });
      projectId = followUp.task.projectId;
      taskId = followUp.taskId;
    } else if (typeof body.projectId === "string" && body.projectId) {
      const project = await prisma.workspaceProject.findFirst({ where: { id: body.projectId, userId: user.id, deletedAt: null }, select: { id: true } });
      if (!project) return NextResponse.json({ ok: false, error: "That project no longer exists." }, { status: 404 });
      projectId = project.id;
    } else {
      projectId = (await getActiveWorkspaceProject(user.id)).id;
    }
    const deck = await prisma.deck.create({
      data: {
        userId: user.id,
        projectId,
        title,
        ...(taskId ? { taskId } : {}),
        // "draft" is what "Draft this" uses too: the briefing's page offers to send it.
        source: emailDraft ? "draft" : body.fromDo === true ? "do" : "text",
        cards: { create: { question: WORKSPACE_BRIEFING_CARD_QUESTION, answer: notes } },
      },
      select: { id: true },
    });
    const slug = await assignCaptureSlug(user.id, deck.id, title).catch(() => null);
    return NextResponse.json({ ok: true, id: deck.id, slug }, { status: 201 });
  } catch (error) {
    console.error("[Captures] create failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to save the capture." }, { status: 500 });
  }
}
