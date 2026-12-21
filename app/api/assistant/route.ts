import { NextResponse } from "next/server";
import { auth, currentUser } from "@clerk/nextjs/server";
import { Prisma } from "@prisma/client";
import { prisma, safeUpsertUser } from "@/lib/db";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { loadActionCards } from "@/lib/assistant/actions";
import { CHAT_MODE, CHAT_ORIGIN, latestChatId, loadChatTurns, readChatId, type StoredTurn } from "@/lib/assistant/chats";
import { AssistantUnavailableError, runAssistant, type ActionCard, type ChatTurn } from "@/lib/assistant/run";
import { safeTimeZone } from "@/lib/assistant/time";
import { getTutorChatEntitlement } from "@/lib/subscriptionAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Assistant turns are stored as ReasoningRun rows with mode "tutor_chat", so they share
// the existing history with the Do page guidance. lib/assistant/chats.ts groups them into chats.

// GET /api/assistant?chat=<id>&project=<id> — a chat in the active project, with action cards.
// Without a chat, or when it was remembered from another project: the most recent one.
export async function GET(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const project = await getActiveWorkspaceProject(user.id);
    const params = new URL(request.url).searchParams;
    const asked = params.get("project") === project.id ? readChatId(params.get("chat")) : null;
    const chatId = asked ?? (await latestChatId(user.id, project.id)) ?? crypto.randomUUID();
    const [turns, entitlement] = await Promise.all([loadChatTurns(user.id, project.id, chatId, 50), getTutorChatEntitlement(clerkUserId)]);
    return NextResponse.json({ ok: true, project, chatId, turns: await serializeTurns(user.id, turns), entitlement });
  } catch (error) {
    console.error("[Assistant] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load the conversation." }, { status: 500 });
  }
}

// POST /api/assistant — { message, timeZone, chatId? } runs the assistant on the active project.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as { message?: unknown; timeZone?: unknown; chatId?: unknown };
    const message = typeof body.message === "string" ? body.message.trim().slice(0, 4000) : "";
    if (!message) return NextResponse.json({ ok: false, error: "Type a message first." }, { status: 400 });

    const entitlement = await getTutorChatEntitlement(clerkUserId);
    if (entitlement.locked) {
      return NextResponse.json({ ok: false, error: entitlement.message, code: "SUBSCRIPTION_REQUIRED", entitlement }, { status: 402 });
    }

    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const project = await getActiveWorkspaceProject(user.id);
    const chatId = readChatId(body.chatId) ?? (await latestChatId(user.id, project.id)) ?? crypto.randomUUID();
    const [previous, clerkUser] = await Promise.all([loadChatTurns(user.id, project.id, chatId, 6), currentUser().catch(() => null)]);
    const history: ChatTurn[] = previous.flatMap((turn) => [
      ...(turn.prompt ? [{ role: "user" as const, content: turn.prompt }] : []),
      ...(turn.finalAnswer ? [{ role: "assistant" as const, content: turn.finalAnswer }] : []),
    ]);
    const email = clerkUser?.emailAddresses.find((address) => address.id === clerkUser.primaryEmailAddressId)?.emailAddress
      ?? clerkUser?.emailAddresses[0]?.emailAddress
      ?? null;

    const result = await runAssistant({
      userId: user.id,
      projectId: project.id,
      message,
      history,
      timeZone: safeTimeZone(body.timeZone),
      email,
    });

    const saved = await prisma.reasoningRun.create({
      data: {
        projectId: project.id,
        userId: user.id,
        mode: CHAT_MODE,
        origin: CHAT_ORIGIN,
        title: project.title,
        prompt: message,
        finalAnswer: result.reply,
        metadata: {
          projectId: project.id,
          chatId,
          actionIds: result.actions.map((action) => action.id),
          toolCalls: result.toolCallsUsed,
          suggestions: result.suggestions.map((item) => ({ ...item, taskId: null })),
        } as Prisma.InputJsonValue,
      },
      select: { id: true, createdAt: true },
    });

    return NextResponse.json({
      ok: true,
      chatId,
      turn: {
        id: saved.id,
        message,
        reply: result.reply,
        actions: result.actions,
        suggestions: result.suggestions.map((item) => ({ ...item, taskId: null })),
        createdAt: saved.createdAt.toISOString(),
      },
      entitlement: await getTutorChatEntitlement(clerkUserId),
    });
  } catch (error) {
    if (error instanceof AssistantUnavailableError) {
      console.error("[Assistant] model unavailable:", error.message);
      return NextResponse.json({ ok: false, error: "Mate-E couldn't reach the AI service. Try again in a moment." }, { status: 503 });
    }
    console.error("[Assistant] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Something went wrong running that request." }, { status: 500 });
  }
}

async function serializeTurns(userId: string, turns: StoredTurn[]) {
  const actionIds = turns.flatMap((turn) => readActionIds(turn.metadata));
  const cards = await loadActionCards(userId, actionIds);
  return turns.map((turn) => ({
    id: turn.id,
    message: turn.prompt ?? "",
    reply: turn.finalAnswer ?? "",
    createdAt: turn.createdAt.toISOString(),
    actions: readActionIds(turn.metadata).map((id) => cards.get(id)).filter((action): action is ActionCard => Boolean(action)),
    suggestions: readSuggestions(turn.metadata),
  }));
}

export type StoredSuggestion = { title: string; due: string | null; taskId: string | null };

function readSuggestions(metadata: Prisma.JsonValue): StoredSuggestion[] {
  const list = metadata && typeof metadata === "object" && !Array.isArray(metadata) ? (metadata as { suggestions?: unknown }).suggestions : null;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item) => {
    const record = (item ?? {}) as { title?: unknown; due?: unknown; taskId?: unknown };
    return typeof record.title === "string"
      ? [{ title: record.title, due: typeof record.due === "string" ? record.due : null, taskId: typeof record.taskId === "string" ? record.taskId : null }]
      : [];
  });
}

function readActionIds(metadata: Prisma.JsonValue): string[] {
  const ids = metadata && typeof metadata === "object" && !Array.isArray(metadata) ? (metadata as { actionIds?: unknown }).actionIds : null;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}
