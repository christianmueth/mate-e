import { NextResponse } from "next/server";
import { createProject, listProjects } from "@/lib/activeWorkspaceProject";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { assertCanCreateProject, EntitlementError } from "@/lib/entitlements";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/projects — the user's projects, most recently updated first, with the active one flagged.
export async function GET() {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    return NextResponse.json({ ok: true, projects: await listProjects(userId) });
  } catch (error) {
    console.error("[Projects] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load projects." }, { status: 500 });
  }
}

// POST /api/projects — { title, goal?, targetDate?, activate? (default true) }
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) return NextResponse.json({ ok: false, error: "A project name is required." }, { status: 400 });
    const targetDate = parseOptionalDate(body.targetDate);
    if (targetDate === undefined) return NextResponse.json({ ok: false, error: "Target date is not a valid date." }, { status: 400 });
    await assertCanCreateProject(userId);
    const project = await createProject(userId, {
      title,
      goal: typeof body.goal === "string" ? body.goal : null,
      targetDate,
      activate: body.activate !== false,
    });
    return NextResponse.json({ ok: true, project }, { status: 201 });
  } catch (error) {
    if (error instanceof EntitlementError) return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: error.status });
    console.error("[Projects] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to create the project." }, { status: 500 });
  }
}

/** null for empty, a Date when valid, undefined when invalid. */
function parseOptionalDate(value: unknown): Date | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? undefined : date;
}
