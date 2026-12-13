import { prisma } from "@/lib/db";
import { callLLMWithTools, type ToolDefinition } from "@/lib/aiClient";
import { recordAiRun } from "@/lib/aiRuns";
import { describeNow } from "@/lib/assistant/time";

/**
 * Handoff from the Do conversation to another tab: one structured summary (not the
 * transcript) that the Plan tab turns into a plan and the Capture tab into a briefing.
 * Nothing is saved here; the user reviews and edits the draft first.
 */

export type HandoffType = "plan" | "capture";

export type Handoff = {
  type: HandoffType;
  projectId: string;
  title: string;
  summary: string;
  /** Plan: steps or tasks discussed. Capture: key facts and decisions. */
  items: string[];
  dates: Array<{ date: string; label: string }>;
  /** Local YYYY-MM-DD, plans only. */
  deadline: string | null;
  openQuestions: string[];
  /** Latest Do turn the draft was built from, for the link back. */
  sourceTurnId: string | null;
};

export class HandoffError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const HANDOFF_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "make_handoff",
    description: "Return the structured summary of the conversation.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short title, under 80 characters." },
        summary: { type: "string", description: "2 to 4 sentences." },
        items: { type: "array", maxItems: 10, items: { type: "string" } },
        dates: {
          type: "array",
          maxItems: 8,
          items: {
            type: "object",
            properties: { date: { type: "string", description: "Local YYYY-MM-DD." }, label: { type: "string" } },
            required: ["date", "label"],
            additionalProperties: false,
          },
        },
        deadline: { type: "string", description: "Overall deadline YYYY-MM-DD, or empty." },
        open_questions: { type: "array", maxItems: 5, items: { type: "string" } },
      },
      required: ["title", "summary", "items", "dates", "deadline", "open_questions"],
      additionalProperties: false,
    },
  },
};

const PROMPTS: Record<HandoffType, string> = {
  plan: "Extract a plan from this conversation between a user and their assistant. title: the goal as a short phrase. summary: what the user wants to achieve and any constraints. items: the concrete steps or tasks discussed, verb-first, in order. dates: deadlines and dates mentioned. deadline: the overall deadline if one was given. open_questions: decisions still open. Use only what the conversation says; leave a field empty rather than invent.",
  capture: "Write a briefing of this conversation between a user and their assistant, for the user to keep. title: the topic. summary: the gist and where things stand. items: the key facts, ideas and decisions, one short line each. dates: dates mentioned. deadline: leave empty. open_questions: what is still unresolved. Use only what the conversation says; leave a field empty rather than invent.",
};

const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (value: unknown, max: number, len: number) =>
  (Array.isArray(value) ? value : []).map((item) => text(item, len)).filter(Boolean).slice(0, max);
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T12:00:00Z`).getTime());

export async function buildHandoff(input: { userId: string; projectId: string; type: HandoffType; timeZone: string; now?: Date }): Promise<Handoff> {
  const turns = await prisma.reasoningRun.findMany({
    where: { userId: input.userId, mode: "tutor_chat", origin: "central_assistant", metadata: { path: ["projectId"], equals: input.projectId } },
    orderBy: { createdAt: "desc" },
    take: 12,
    select: { id: true, prompt: true, finalAnswer: true },
  });
  if (!turns.length) throw new HandoffError("Talk with Mate-E first, then turn the conversation into a plan or capture.");
  const transcript = [...turns]
    .reverse()
    .map((turn) => `User: ${(turn.prompt ?? "").slice(0, 1500)}\nMate-E: ${(turn.finalAnswer ?? "").slice(0, 2500)}`)
    .join("\n\n")
    .slice(-16_000);

  const response = await callLLMWithTools(
    [
      { role: "system", content: `${PROMPTS[input.type]}\n\nNow: ${describeNow(input.now ?? new Date(), input.timeZone)} (${input.timeZone}).` },
      { role: "user", content: transcript },
    ],
    [HANDOFF_TOOL],
    { toolChoice: { function: "make_handoff" }, maxTokens: 1200, temperature: 0.2, timeoutMs: 45_000 }
  );
  await recordAiRun(
    { feature: `handoff_${input.type}`, trigger: "chat", userId: input.userId, projectId: input.projectId },
    response.ok
      ? { model: response.model, ok: true, inputTokens: response.usage.inputTokens, outputTokens: response.usage.outputTokens }
      : { model: process.env.OPENAI_ASSISTANT_MODEL || process.env.OPENAI_MODEL || "gpt-4o-mini", ok: false },
    null
  );
  if (!response.ok) throw new HandoffError("Mate-E couldn't draft that right now. Try again in a moment.", 503);

  let raw: Record<string, unknown> = {};
  try {
    const call = response.toolCalls.find((item) => item.function.name === "make_handoff");
    raw = call ? (JSON.parse(call.function.arguments || "{}") as Record<string, unknown>) : {};
  } catch {
    raw = {};
  }
  const title = text(raw.title, 120);
  if (!title) throw new HandoffError("Mate-E couldn't find enough in the conversation to draft that.", 422);
  const deadline = text(raw.deadline, 10);
  return {
    type: input.type,
    projectId: input.projectId,
    title,
    summary: typeof raw.summary === "string" ? raw.summary.trim().slice(0, 1200) : "",
    items: list(raw.items, 10, 200),
    dates: (Array.isArray(raw.dates) ? raw.dates : []).flatMap((item) => {
      const record = (item ?? {}) as { date?: unknown; label?: unknown };
      const date = text(record.date, 10);
      const label = text(record.label, 160);
      return isDate(date) && label ? [{ date, label }] : [];
    }).slice(0, 8),
    deadline: input.type === "plan" && isDate(deadline) ? deadline : null,
    openQuestions: list(raw.open_questions, 5, 200),
    sourceTurnId: turns[0].id,
  };
}

/** The briefing text a capture handoff is saved as. */
export function handoffToMarkdown(handoff: Pick<Handoff, "summary" | "items" | "dates" | "openQuestions">) {
  const parts: string[] = [];
  if (handoff.summary.trim()) parts.push(handoff.summary.trim());
  if (handoff.items.length) parts.push(`## Key points\n${handoff.items.map((item) => `- ${item}`).join("\n")}`);
  if (handoff.dates.length) parts.push(`## Dates\n${handoff.dates.map((item) => `- ${item.date}: ${item.label}`).join("\n")}`);
  if (handoff.openQuestions.length) parts.push(`## Open questions\n${handoff.openQuestions.map((item) => `- ${item}`).join("\n")}`);
  return parts.join("\n\n");
}
