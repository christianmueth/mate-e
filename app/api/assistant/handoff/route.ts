import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { readChatId } from "@/lib/assistant/chats";
import { safeTimeZone } from "@/lib/assistant/time";
import { buildHandoff, HandoffError } from "@/lib/handoff";
import { getTutorChatEntitlement } from "@/lib/subscriptionAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/assistant/handoff — { type: "plan" | "capture", timeZone } drafts a structured
// summary of the active project's Do conversation for the Plan or Capture tab. Saves nothing.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as { type?: unknown; timeZone?: unknown; chatId?: unknown };
    const type = body.type === "plan" || body.type === "capture" ? body.type : null;
    if (!type) return NextResponse.json({ ok: false, error: "Choose plan or capture." }, { status: 400 });

    const entitlement = await getTutorChatEntitlement(clerkUserId);
    if (entitlement.locked) {
      return NextResponse.json({ ok: false, error: entitlement.message, code: "SUBSCRIPTION_REQUIRED" }, { status: 402 });
    }
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const project = await getActiveWorkspaceProject(user.id);
    const handoff = await buildHandoff({ userId: user.id, projectId: project.id, chatId: readChatId(body.chatId), type, timeZone: safeTimeZone(body.timeZone) });
    return NextResponse.json({ ok: true, handoff });
  } catch (error) {
    if (error instanceof HandoffError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Handoff] failed:", error);
    return NextResponse.json({ ok: false, error: "Couldn't draft that right now." }, { status: 500 });
  }
}
