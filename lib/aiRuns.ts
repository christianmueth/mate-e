import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/**
 * AI run logging (build guide: "every AI call is logged in ai_runs"). One AiRun row per
 * LLM call with model, tokens and estimated cost, which gives per-user cost for pricing
 * the plans and, later, counting usage against limits.
 */

export type AiRunTrigger = "chat" | "schedule" | "monitor";

export type AiRunContext = {
  /** Which product feature made the call, e.g. "tutor_chat", "flashcards". */
  feature: string;
  trigger?: AiRunTrigger;
  /** Internal User.id. When omitted, the signed-in Clerk user of the request is used. */
  userId?: string | null;
  projectId?: string | null;
};

// USD per 1M tokens [input, output]. Override for other models with
// AI_PRICE_INPUT_PER_MTOK / AI_PRICE_OUTPUT_PER_MTOK.
const PRICES_PER_MTOK: Record<string, [number, number]> = {
  "gpt-4o-mini": [0.15, 0.6],
  "gpt-4o": [2.5, 10],
  "gpt-4.1-nano": [0.1, 0.4],
  "gpt-4.1-mini": [0.4, 1.6],
  "gpt-4.1": [2, 8],
  "gpt-5-nano": [0.05, 0.4],
  "gpt-5-mini": [0.25, 2],
  "gpt-5": [1.25, 10],
};

export function estimateCostUsd(model: string, inputTokens?: number | null, outputTokens?: number | null) {
  if (inputTokens == null && outputTokens == null) return null;
  const envInput = Number(process.env.AI_PRICE_INPUT_PER_MTOK);
  const envOutput = Number(process.env.AI_PRICE_OUTPUT_PER_MTOK);
  let prices: [number, number] | undefined =
    Number.isFinite(envInput) && Number.isFinite(envOutput) && process.env.AI_PRICE_INPUT_PER_MTOK
      ? [envInput, envOutput]
      : undefined;
  if (!prices) {
    // Longest matching prefix, so dated snapshots ("gpt-4o-mini-2024-07-18") resolve.
    const key = Object.keys(PRICES_PER_MTOK)
      .filter((name) => model === name || model.startsWith(`${name}-`))
      .sort((a, b) => b.length - a.length)[0];
    prices = key ? PRICES_PER_MTOK[key] : undefined;
  }
  if (!prices) return null;
  return ((inputTokens ?? 0) * prices[0] + (outputTokens ?? 0) * prices[1]) / 1_000_000;
}

type AiRunResult = { model: string; ok: boolean; inputTokens?: number | null; outputTokens?: number | null };

async function currentClerkUserId() {
  try {
    const { auth } = await import("@clerk/nextjs/server");
    return (await auth()).userId ?? null;
  } catch {
    return null; // outside a request (scripts, background jobs without a user)
  }
}

async function resolveUserId(context: AiRunContext, clerkUserId: string | null) {
  if (context.userId !== undefined) return context.userId;
  if (!clerkUserId) return null;
  const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } });
  return user?.id ?? null;
}

/**
 * Log a call without slowing the response: the signed-in user is read now (request
 * APIs are only reliable during the request) and the row is written after the response.
 */
export async function logAiRunInBackground(context: AiRunContext, result: AiRunResult) {
  const clerkUserId = context.userId !== undefined ? null : await currentClerkUserId();
  const { runAfterResponse } = await import("@/lib/analytics");
  runAfterResponse(() => recordAiRun(context, result, clerkUserId));
}

/** Record one LLM call. Never throws. Returns the AiRun id when it was saved. */
export async function recordAiRun(context: AiRunContext, result: AiRunResult, clerkUserId?: string | null) {
  try {
    const userId = await resolveUserId(context, clerkUserId === undefined ? await currentClerkUserId() : clerkUserId);
    const cost = result.ok ? estimateCostUsd(result.model, result.inputTokens, result.outputTokens) : null;
    const run = await prisma.aiRun.create({
      data: {
        userId,
        projectId: context.projectId ?? null,
        feature: context.feature.slice(0, 64),
        trigger: context.trigger ?? "chat",
        model: result.model,
        inputTokens: result.inputTokens ?? null,
        outputTokens: result.outputTokens ?? null,
        costUsd: cost == null ? null : new Prisma.Decimal(cost.toFixed(6)),
        ok: result.ok,
      },
      select: { id: true },
    });
    return run.id;
  } catch (error) {
    console.warn("[aiRuns] failed to record run:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Mark whether the user kept what an AI run produced (task plan accepted, draft saved...). */
export async function markAiRunAccepted(runId: string, accepted: boolean) {
  await prisma.aiRun.updateMany({ where: { id: runId }, data: { accepted } }).catch(() => undefined);
}
