import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/**
 * The Do page's conversations. A project holds any number of chats; each message and its reply
 * is one ReasoningRun row, and the row's metadata.chatId says which chat it belongs to. Rows
 * from before there were separate chats have no chatId and are grouped by day ("day-2026-12-20").
 *
 * Deleting chats never gives back AI requests: those are counted from analytics events.
 */
export const CHAT_MODE = "tutor_chat";
export const CHAT_ORIGIN = "central_assistant";

export type StoredTurn = { id: string; prompt: string | null; finalAnswer: string | null; createdAt: Date; metadata: Prisma.JsonValue };
export type ChatSummary = { id: string; title: string; messages: number; updatedAt: string };

const CHAT_KEY = Prisma.sql`coalesce("metadata"->>'chatId', 'day-' || to_char("createdAt", 'YYYY-MM-DD'))`;
const inProject = (userId: string, projectId: string) =>
  Prisma.sql`"userId" = ${userId} AND "mode" = ${CHAT_MODE} AND "origin" = ${CHAT_ORIGIN} AND "metadata"->>'projectId' = ${projectId}`;

/** A chat id sent by the browser, or null when it isn't one. */
export function readChatId(value: unknown) {
  return typeof value === "string" && /^[A-Za-z0-9-]{1,64}$/.test(value) ? value : null;
}

/** The project's chats, most recent first. Each is named after its first message. */
export async function listChats(userId: string, projectId: string, take = 50): Promise<ChatSummary[]> {
  const rows = await prisma.$queryRaw<Array<{ id: string; title: string | null; messages: number; updatedAt: Date }>>`
    SELECT ${CHAT_KEY} AS "id",
           (array_agg(left("prompt", 200) ORDER BY "createdAt" ASC))[1] AS "title",
           count(*)::int AS "messages",
           max("createdAt") AS "updatedAt"
    FROM "ReasoningRun"
    WHERE ${inProject(userId, projectId)}
    GROUP BY 1
    ORDER BY max("createdAt") DESC
    LIMIT ${take}`;
  return rows.map((row) => ({
    id: row.id,
    title: row.title?.replace(/\s+/g, " ").trim().slice(0, 80) || "Untitled chat",
    messages: row.messages,
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export async function latestChatId(userId: string, projectId: string) {
  return (await listChats(userId, projectId, 1))[0]?.id ?? null;
}

/** The last `take` messages of a chat, oldest first. */
export async function loadChatTurns(userId: string, projectId: string, chatId: string, take: number): Promise<StoredTurn[]> {
  const rows = await prisma.$queryRaw<StoredTurn[]>`
    SELECT "id", "prompt", "finalAnswer", "createdAt", "metadata"
    FROM "ReasoningRun"
    WHERE ${inProject(userId, projectId)} AND ${CHAT_KEY} = ${chatId}
    ORDER BY "createdAt" DESC
    LIMIT ${take}`;
  return rows.reverse();
}

/** Permanently deletes one chat, or every chat in the project. Goals and events made from them stay. */
export async function deleteChats(userId: string, projectId: string, chatId: string | "all") {
  const only = chatId === "all" ? Prisma.empty : Prisma.sql`AND ${CHAT_KEY} = ${chatId}`;
  return prisma.$executeRaw`DELETE FROM "ReasoningRun" WHERE ${inProject(userId, projectId)} ${only}`;
}
