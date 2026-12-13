import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { callLLMWithTools, type ToolMessage } from "@/lib/aiClient";
import { markAiRunAccepted, recordAiRun, type AiRunTrigger } from "@/lib/aiRuns";
import { runAfterResponse, track } from "@/lib/analytics";
import { buildAssistantContext } from "@/lib/assistant/context";
import { getTool, TOOL_DEFINITIONS, ToolInputError, type ToolContext } from "@/lib/assistant/tools";

/**
 * The central assistant loop (build guide, "Foundation"): build the context pack, call
 * the model with the tool list, run the tools it asks for, feed results back, and stop
 * when it answers. Callable with a user present (trigger "chat") or without one
 * ("schedule", "monitor") so scheduled instructions reuse the same loop.
 */

export const DEFAULT_TOOL_BUDGET = 8;
const MAX_MODEL_ROUNDS = 6;

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type ActionCard = {
  id: string;
  tool: string;
  status: "PROPOSED" | "APPLIED" | "REJECTED" | "UNDONE";
  summary: string;
};

export type AssistantResult = {
  reply: string;
  actions: ActionCard[];
  toolCallsUsed: number;
};

export class AssistantUnavailableError extends Error {}

const SYSTEM_RULES = `You are Mate-E, the user's planning assistant. You manage their project's tasks, calendar and memory by calling tools.

How to work:
- When the user asks for a change, make it with tools and then confirm briefly what you did. Do not ask permission for ordinary changes; every change can be undone.
- Deleting tasks or events only creates a proposal the user approves. Say it is waiting for their approval.
- Never claim you did something unless a tool call succeeded. If a tool returns an error, fix the input or tell the user.
- Use the task and event ids from the context. Call list_tasks or list_events when you need items not shown.
- Use update_tasks for several changes at once instead of many separate calls.
- Before adding a time block, use find_free_time unless the user gave an exact time.
- All dates and times you read and write are the user's local time (see "Now"). Work out weekdays from "Now". "Move to next week" means one week later; "Monday" means the next Monday after today.
- A reminder on a day ("remind me Monday") is a task due that day unless they ask for a calendar reminder.
- Use remember only for durable decisions, facts, preferences or blockers that will matter later.
- If the request is ambiguous in a way that changes the result, ask one short question instead of guessing.
- If the request has nothing to do with the user's work or plans, say so in one sentence and offer a relevant next step.
- Reply in plain language: a sentence or two, or a short "-" list. No headings.`;

export async function runAssistant(input: {
  userId: string;
  projectId: string;
  message: string;
  history?: ChatTurn[];
  timeZone: string;
  email?: string | null;
  trigger?: AiRunTrigger;
  feature?: string;
  toolBudget?: number;
}): Promise<AssistantResult> {
  const trigger = input.trigger ?? "chat";
  const feature = input.feature ?? "assistant";
  const context = await buildAssistantContext(input.userId, input.projectId, input.timeZone);
  const toolContext: ToolContext = {
    userId: input.userId,
    projectId: input.projectId,
    projectTitle: context.projectTitle,
    timeZone: input.timeZone,
    email: input.email ?? null,
  };

  const messages: ToolMessage[] = [
    { role: "system", content: `${SYSTEM_RULES}\n\n${trigger === "chat" ? "" : "No user is present: this is a scheduled run. Do the instruction and report the result.\n\n"}Context:\n${context.text}` },
    ...(input.history ?? []).slice(-8).map((turn) => ({ role: turn.role, content: turn.content.slice(0, 2000) }) as ToolMessage),
    { role: "user", content: input.message.slice(0, 4000) },
  ];

  let budget = input.toolBudget ?? DEFAULT_TOOL_BUDGET;
  let toolCallsUsed = 0;
  const actions: ActionCard[] = [];
  const runIds: string[] = [];
  let reply: string | null = null;

  for (let round = 0; round < MAX_MODEL_ROUNDS && reply === null; round++) {
    const allowTools = budget > 0 && round < MAX_MODEL_ROUNDS - 1;
    const response = await callLLMWithTools(messages, TOOL_DEFINITIONS, { toolChoice: allowTools ? "auto" : "none" });
    const runId = await recordAiRun(
      { feature, trigger, userId: input.userId, projectId: input.projectId },
      response.ok
        ? { model: response.model, ok: true, inputTokens: response.usage.inputTokens, outputTokens: response.usage.outputTokens }
        : { model: process.env.OPENAI_ASSISTANT_MODEL || process.env.OPENAI_MODEL || "gpt-4o-mini", ok: false },
      null
    );
    if (runId) runIds.push(runId);
    if (!response.ok) throw new AssistantUnavailableError(response.message || response.reason);

    if (!response.toolCalls.length || !allowTools) {
      reply = response.content?.trim() || "";
      break;
    }

    messages.push({ role: "assistant", content: response.content, tool_calls: response.toolCalls });
    for (const call of response.toolCalls) {
      let result: unknown;
      if (budget <= 0) {
        result = { error: "Tool limit for this request reached. Answer with what you have and say what is left." };
      } else {
        budget--;
        toolCallsUsed++;
        result = await executeToolCall(toolContext, call.function.name, call.function.arguments, runId, actions);
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result).slice(0, 12_000) });
    }
  }

  if (!reply) {
    reply = actions.length ? "Done." : "I couldn't finish that. Could you rephrase or break it into smaller steps?";
  }

  const appliedCount = actions.filter((action) => action.status === "APPLIED").length;
  if (appliedCount && runIds[0]) void markAiRunAccepted(runIds[0], true);
  if (appliedCount) {
    runAfterResponse(() => track(input.userId, "ai_output_accepted", { projectId: input.projectId, properties: { via: "applied", count: appliedCount } }));
  }
  runAfterResponse(() => track(input.userId, "ai_request", {
    projectId: input.projectId,
    properties: { feature, trigger, toolCalls: toolCallsUsed, actions: actions.length },
  }));

  return { reply, actions, toolCallsUsed };
}

async function executeToolCall(ctx: ToolContext, name: string, rawArgs: string, runId: string | null, actions: ActionCard[]) {
  const tool = getTool(name);
  if (!tool) return { error: `Unknown tool ${name}.` };

  let args: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawArgs || "{}");
    args = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return { error: "Arguments were not valid JSON." };
  }

  try {
    const outcome = await tool.run(ctx, args);
    if (outcome.kind === "read") return outcome.result;

    const action = await prisma.assistantAction.create({
      data: {
        userId: ctx.userId,
        projectId: ctx.projectId,
        runId,
        tool: name,
        summary: outcome.summary.slice(0, 300),
        args: args as Prisma.InputJsonValue,
        before: outcome.kind === "applied" ? toJson(outcome.before) : Prisma.JsonNull,
        after: outcome.kind === "applied" ? toJson(outcome.after) : Prisma.JsonNull,
        status: outcome.kind === "applied" ? "APPLIED" : "PROPOSED",
      },
      select: { id: true },
    });
    actions.push({ id: action.id, tool: name, status: outcome.kind === "applied" ? "APPLIED" : "PROPOSED", summary: outcome.summary });
    if (outcome.kind === "proposed") {
      return { status: "proposed", note: "Saved as a proposal. It happens only if the user approves it in the app." };
    }
    return { status: "done", ...(outcome.result as object) };
  } catch (error) {
    if (error instanceof ToolInputError) return { error: error.message };
    console.error(`[assistant] tool ${name} failed:`, error);
    return { error: "That action failed on the server." };
  }
}

function toJson(value: unknown) {
  return value === null || value === undefined ? Prisma.JsonNull : (value as Prisma.InputJsonValue);
}
