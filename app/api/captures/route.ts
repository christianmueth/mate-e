import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { listCaptures } from "@/lib/captures";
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
