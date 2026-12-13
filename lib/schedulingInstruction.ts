import { callLLMWithTools, type ToolDefinition } from "@/lib/aiClient";
import { recordAiRun } from "@/lib/aiRuns";
import { describeNow } from "@/lib/assistant/time";
import { sanitizePreferences, type SchedulingPreferences } from "@/lib/calendarPlanner";

/**
 * Turn "mornings only, not Friday, max 2 hours" into scheduling preferences, so the user
 * can ask Mate-E for a different suggestion in their own words.
 */

const PREFERENCES_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "set_preferences",
    description: "Scheduling preferences extracted from the user's request. Leave out anything they did not ask for.",
    parameters: {
      type: "object",
      properties: {
        time_of_day: { type: "string", enum: ["any", "morning", "afternoon", "evening"] },
        avoid_weekdays: { type: "array", items: { type: "integer", minimum: 0, maximum: 6 }, description: "0 = Sunday ... 6 = Saturday." },
        max_block_minutes: { type: "integer", description: "Longest single session, if they want shorter sessions. Omit for 'one long block'." },
        not_before: { type: "string", description: "Local date YYYY-MM-DD if they want nothing before a day (e.g. 'start next week')." },
      },
      additionalProperties: false,
    },
  },
};

export async function parseSchedulingInstruction(input: {
  instruction: string;
  timeZone: string;
  userId: string;
  projectId: string;
  now?: Date;
}): Promise<SchedulingPreferences> {
  const instruction = input.instruction.trim().slice(0, 400);
  if (!instruction) return {};
  const response = await callLLMWithTools(
    [
      { role: "system", content: `Extract scheduling preferences from the request. Now: ${describeNow(input.now ?? new Date(), input.timeZone)} (${input.timeZone}). Mornings end at noon, afternoons start at noon, evenings are after 5pm.` },
      { role: "user", content: instruction },
    ],
    [PREFERENCES_TOOL],
    { toolChoice: { function: "set_preferences" }, maxTokens: 200, temperature: 0, timeoutMs: 20_000 }
  );
  await recordAiRun(
    { feature: "calendar_reschedule", trigger: "chat", userId: input.userId, projectId: input.projectId },
    response.ok
      ? { model: response.model, ok: true, inputTokens: response.usage.inputTokens, outputTokens: response.usage.outputTokens }
      : { model: process.env.OPENAI_ASSISTANT_MODEL || process.env.OPENAI_MODEL || "gpt-4o-mini", ok: false },
    null
  );
  if (!response.ok) throw new Error("Mate-E couldn't read that request right now. Try again, or edit the times directly.");
  const call = response.toolCalls.find((item) => item.function.name === "set_preferences");
  let raw: Record<string, unknown> = {};
  try {
    raw = call ? (JSON.parse(call.function.arguments) as Record<string, unknown>) : {};
  } catch {
    raw = {};
  }
  return sanitizePreferences({
    timeOfDay: raw.time_of_day,
    avoidWeekdays: raw.avoid_weekdays,
    maxBlockMinutes: raw.max_block_minutes,
    notBefore: raw.not_before,
  });
}
