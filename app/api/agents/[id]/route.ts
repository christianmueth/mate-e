import { NextResponse } from "next/server";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { addProposedGoals, AgentError, cancelAgentJob, closeAgentJob, retryAgentJob, runAgentJob } from "@/lib/agents";
import { runAfterResponse } from "@/lib/analytics";
import { TaskError } from "@/lib/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// POST /api/agents/:id — { action: "cancel" | "retry" | "add_goals" | "close" | "reopen", indexes?: number[] }
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; indexes?: unknown };
    if (body.action === "cancel") {
      if (!(await cancelAgentJob(userId, id))) return NextResponse.json({ ok: false, error: "That job isn't running." }, { status: 404 });
      return NextResponse.json({ ok: true, message: "Job stopped." });
    }
    if (body.action === "retry") {
      if (!(await retryAgentJob(userId, id))) return NextResponse.json({ ok: false, error: "Only a failed job can be retried." }, { status: 404 });
      runAfterResponse(() => runAgentJob(id, { budgetMs: 100_000 }));
      return NextResponse.json({ ok: true, message: "Trying again from where it stopped." });
    }
    if (body.action === "close" || body.action === "reopen") {
      if (!(await closeAgentJob(userId, id, body.action === "close"))) {
        return NextResponse.json({ ok: false, error: body.action === "close" ? "Only a finished job can be closed." : "That job isn't closed." }, { status: 404 });
      }
      return NextResponse.json({ ok: true });
    }
    if (body.action === "add_goals") {
      const indexes = Array.isArray(body.indexes) ? body.indexes.filter((value): value is number => Number.isInteger(value)) : [];
      const added = await addProposedGoals(userId, id, indexes);
      return NextResponse.json({ ok: true, added });
    }
    return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
  } catch (error) {
    if (error instanceof AgentError || error instanceof TaskError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[Agents] action failed:", error);
    return NextResponse.json({ ok: false, error: "That didn't work." }, { status: 500 });
  }
}
