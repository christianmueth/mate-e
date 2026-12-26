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
import { attachedText, ContextFileError, MAX_FILES_PER_MESSAGE, saveContextFiles } from "@/lib/contextFiles";
import { markGoalChanged } from "@/lib/goalBrief";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A presentation made in the chat is built the full way (research, pictures, fact check): a few minutes.
export const maxDuration = 300;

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
    const serialized = await serializeTurns(user.id, turns);
    // The goal the chat is about: the latest turn's.
    const goalId = [...serialized].reverse().find((turn) => turn.goalId)?.goalId ?? null;
    const goal = goalId ? await prisma.planTask.findFirst({ where: { id: goalId, userId: user.id, projectId: project.id, deletedAt: null }, select: { id: true, title: true } }) : null;
    return NextResponse.json({ ok: true, project, chatId, turns: serialized, goal, entitlement });
  } catch (error) {
    console.error("[Assistant] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load the conversation." }, { status: 500 });
  }
}

// POST /api/assistant — { message, timeZone, chatId?, goalId?, attachments?: [{ url, name }] } runs the
// assistant on the active project. With goalId the chat is about that goal; attached files (uploaded to
// Blob by the browser) are read, kept as text for the goal or project, and sent with the message.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as { message?: unknown; timeZone?: unknown; chatId?: unknown; goalId?: unknown; attachments?: unknown };
    const uploads = Array.isArray(body.attachments)
      ? body.attachments.flatMap((item) => {
          const record = (item ?? {}) as { url?: unknown; name?: unknown };
          return typeof record.url === "string" && typeof record.name === "string" ? [{ url: record.url, name: record.name }] : [];
        })
      : [];
    if (uploads.length > MAX_FILES_PER_MESSAGE) return NextResponse.json({ ok: false, error: `Attach up to ${MAX_FILES_PER_MESSAGE} files at a time.` }, { status: 400 });
    const typed = typeof body.message === "string" ? body.message.trim().slice(0, 4000) : "";
    const message = typed || (uploads.length ? (uploads.length === 1 ? "Here is a file for this." : "Here are some files for this.") : "");
    if (!message) return NextResponse.json({ ok: false, error: "Type a message first." }, { status: 400 });

    const entitlement = await getTutorChatEntitlement(clerkUserId);
    if (entitlement.locked) {
      return NextResponse.json({ ok: false, error: entitlement.message, code: "SUBSCRIPTION_REQUIRED", entitlement }, { status: 402 });
    }

    const user = await safeUpsertUser(clerkUserId, { id: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    const project = await getActiveWorkspaceProject(user.id);
    const chatId = readChatId(body.chatId) ?? (await latestChatId(user.id, project.id)) ?? crypto.randomUUID();
    // A goal of this project (not a step of one) the chat is about.
    const goal = typeof body.goalId === "string" && body.goalId
      ? await prisma.planTask.findFirst({ where: { id: body.goalId, userId: user.id, projectId: project.id, parentId: null, deletedAt: null }, select: { id: true, title: true } })
      : null;
    let files: Array<{ id: string; name: string }> = [];
    let unreadable: string[] = [];
    if (uploads.length) {
      try {
        const result = await saveContextFiles(user.id, project.id, goal?.id ?? null, uploads);
        files = result.saved.map((file) => ({ id: file.id, name: file.name }));
        unreadable = result.unreadable;
      } catch (error) {
        if (error instanceof ContextFileError) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
        throw error;
      }
      if (!files.length) return NextResponse.json({ ok: false, error: `Mate-E couldn't find any text in ${unreadable.join(", ")}. A scanned PDF has none: try the original document.` }, { status: 400 });
    }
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
      focusGoalId: goal?.id ?? null,
      attachments: [
        await attachedText(user.id, files.map((file) => file.id)),
        unreadable.length ? `(No text could be read from ${unreadable.join(", ")}: tell the user.)` : "",
      ].filter(Boolean).join("\n\n"),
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
          ...(goal ? { goalId: goal.id } : {}),
          ...(files.length ? { attachments: files } : {}),
        } as Prisma.InputJsonValue,
      },
      select: { id: true, createdAt: true },
    });
    // Talking about a goal (or giving it a file) can change what it needs: its running summary is rewritten.
    if (goal) await markGoalChanged(user.id, goal.id, true);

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
        goalId: goal?.id ?? null,
        attachments: files,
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
    goalId: readMeta(turn.metadata).goalId,
    attachments: readMeta(turn.metadata).attachments,
  }));
}

/** The goal a turn was about, and the files attached to it. */
function readMeta(metadata: Prisma.JsonValue) {
  const record = metadata && typeof metadata === "object" && !Array.isArray(metadata) ? (metadata as { goalId?: unknown; attachments?: unknown }) : {};
  const attachments = Array.isArray(record.attachments)
    ? record.attachments.flatMap((item) => {
        const file = (item ?? {}) as { id?: unknown; name?: unknown };
        return typeof file.id === "string" && typeof file.name === "string" ? [{ id: file.id, name: file.name }] : [];
      })
    : [];
  return { goalId: typeof record.goalId === "string" ? record.goalId : null, attachments };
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
