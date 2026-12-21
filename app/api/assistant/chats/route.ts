import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { deleteChats, listChats, readChatId } from "@/lib/assistant/chats";
import { safeUpsertUser } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const failed = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

async function signedInUser() {
  const { userId } = await auth();
  if (!userId) return { error: failed("Sign in to continue.", 401) };
  const user = await safeUpsertUser(userId, { id: true });
  return user ? { userId: user.id as string } : { error: failed("Storage is unavailable.", 503) };
}

// GET /api/assistant/chats — the active project's chats, most recent first.
export async function GET() {
  try {
    const { userId, error } = await signedInUser();
    if (error) return error;
    const project = await getActiveWorkspaceProject(userId);
    return NextResponse.json({ ok: true, projectId: project.id, chats: await listChats(userId, project.id) });
  } catch (error) {
    console.error("[Assistant] list chats failed:", error);
    return failed("Couldn't load your chats.", 500);
  }
}

// DELETE /api/assistant/chats — { projectId, chat: "<id>" } or { projectId, all: true }. The
// project must still be the active one, so a stale tab can't clear another project's chats.
export async function DELETE(request: Request) {
  try {
    const { userId, error } = await signedInUser();
    if (error) return error;
    const body = (await request.json().catch(() => null)) as { projectId?: unknown; chat?: unknown; all?: unknown } | null;
    const chatId = body?.all === true ? "all" : readChatId(body?.chat);
    if (!chatId || (chatId === "all" && body?.all !== true)) return failed("Choose a chat to delete.", 400);
    const project = await getActiveWorkspaceProject(userId);
    if (body?.projectId !== project.id) return failed("You switched projects in another tab. Reload the page and try again.", 409);
    return NextResponse.json({ ok: true, deleted: await deleteChats(userId, project.id, chatId) });
  } catch (error) {
    console.error("[Assistant] delete chats failed:", error);
    return failed("Couldn't delete that.", 500);
  }
}
