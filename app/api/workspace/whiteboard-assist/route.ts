import { auth } from "@clerk/nextjs/server";
import { NextResponse, after } from "next/server";
import { track } from "@/lib/analytics";
import { safeUpsertUser } from "@/lib/db";
import { getWhiteboardAssistEntitlement } from "@/lib/subscriptionAccess";
import { runBoardAssist, type BoardAssistMode, type BoardItemInput } from "@/lib/boardAssist";
import type { DiagramStyle } from "@/lib/boardLayout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

const MODES: BoardAssistMode[] = ["drawing", "from-note", "organize"];

// POST /api/workspace/whiteboard-assist
//   { mode: "drawing", prompt }
//   { mode: "from-note", style: "diagram" | "concept-map" | "flowchart", prompt }
//   { mode: "organize", prompt?, items: [{ id, kind, text, x, y, width, height }] }
// Returns a plan; the board lays it out and adds it (one undo step).
export async function POST(req: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const mode = MODES.includes(body.mode as BoardAssistMode) ? (body.mode as BoardAssistMode) : null;
    if (!mode) return NextResponse.json({ ok: false, error: "Unknown board action." }, { status: 400 });

    const entitlement = await getWhiteboardAssistEntitlement(clerkUserId);
    if (entitlement.locked) {
      return NextResponse.json({ ok: false, error: entitlement.message, code: "SUBSCRIPTION_REQUIRED", entitlement }, { status: 402 });
    }

    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (user) after(() => track(user.id, "ai_request", { properties: { feature: `board_${mode}` } }));

    const result = await runBoardAssist(
      {
        mode,
        prompt: typeof body.prompt === "string" ? body.prompt : "",
        style: typeof body.style === "string" ? (body.style as DiagramStyle) : undefined,
        items: Array.isArray(body.items) ? (body.items as BoardItemInput[]) : [],
        boardGoal: typeof body.boardGoal === "string" ? body.boardGoal : "",
      },
      { userId: user?.id ?? null },
    );
    if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: result.status });

    return NextResponse.json({ ...result, entitlement: user ? await getWhiteboardAssistEntitlement(clerkUserId) : entitlement });
  } catch (error) {
    console.error("[board-assist] failed:", error);
    return NextResponse.json({ ok: false, error: "The board assistant is unavailable right now." }, { status: 500 });
  }
}
