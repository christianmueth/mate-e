/* eslint-disable @typescript-eslint/no-explicit-any */
import { logAiRunInBackground, type AiRunContext } from "@/lib/aiRuns";

/** Text, or text plus images (image_url parts) for vision-capable models. */
export type MessageContent =
  | string
  | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } }>;

interface Message {
  role: "system" | "user" | "assistant";
  content: MessageContent;
}

function stripThinkBlocks(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>\s*/gi, "")
    .replace(/<\/think>\s*/gi, "")
    .trim();
}

function coerceToString(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value == null) return null;

  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

function safeEndpointLabel(endpoint: string): string {
  try {
    const url = new URL(endpoint);
    return `${url.host}${url.pathname}`;
  } catch {
    return endpoint;
  }
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

function extractTextFromOpenAIResponse(data: any): string | null {
  const directContent = data?.choices?.[0]?.message?.content;
  if (typeof directContent === "string") {
    const cleaned = stripThinkBlocks(directContent);
    return cleaned || null;
  }

  if (Array.isArray(directContent)) {
    const joined = directContent
      .map((part) => {
        if (typeof part === "string") return part;
        if (typeof part?.text === "string") return part.text;
        return "";
      })
      .join("");
    const cleaned = stripThinkBlocks(joined);
    return cleaned || null;
  }

  const fallback =
    data?.output_text ??
    data?.output?.[0]?.content?.find?.((part: any) => typeof part?.text === "string")?.text ??
    data?.output?.[0]?.content?.[0]?.text;

  const coerced = coerceToString(fallback);
  if (!coerced) return null;

  const cleaned = stripThinkBlocks(coerced);
  return cleaned || null;
}

export type LLMFailureReason =
  | "NOT_CONFIGURED"
  | "HTTP_ERROR"
  | "STATUS_HTTP_ERROR"
  | "JOB_FAILED"
  | "TIMEOUT"
  | "EMPTY_OUTPUT"
  | "EXCEPTION";

export type CallLLMResult =
  | {
      ok: true;
      content: string;
      jobId?: string;
      model?: string;
      usage?: { inputTokens?: number; outputTokens?: number };
    }
  | {
      ok: false;
      reason: LLMFailureReason;
      httpStatus?: number;
      jobId?: string;
      lastStatus?: string;
      message?: string;
    };

export type CallLLMOptions = {
  topP?: number;
  stop?: string[];
  guidedJson?: unknown;
  responseFormat?: unknown;
  extraBody?: Record<string, unknown>;
  timeoutMs?: number;
  disableOpenAICompat?: boolean;
  /** Labels the AiRun row this call writes. Every call is logged; unlabeled ones as "unlabeled". */
  run?: AiRunContext;
  /** Overrides OPENAI_MODEL for this call (a chat-completions model that accepts max_tokens). */
  model?: string;
};

export async function callLLMResult(
  messages: Message[],
  maxTokens = 4000,
  temperature = 0.7,
  options?: CallLLMOptions
): Promise<CallLLMResult> {
  const result = await callOpenAI(messages, maxTokens, temperature, options);
  if (!(result.ok === false && result.reason === "NOT_CONFIGURED")) {
    await logAiRunInBackground(options?.run ?? { feature: "unlabeled" }, {
      model: (result.ok && result.model) || options?.model || process.env.OPENAI_MODEL || "gpt-4o-mini",
      ok: result.ok,
      inputTokens: result.ok ? result.usage?.inputTokens : null,
      outputTokens: result.ok ? result.usage?.outputTokens : null,
    }).catch(() => undefined);
  }
  return result;
}

async function callOpenAI(
  messages: Message[],
  maxTokens: number,
  temperature: number,
  options?: CallLLMOptions
): Promise<CallLLMResult> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const model = options?.model || process.env.OPENAI_MODEL || "gpt-4o-mini";
  const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const endpoint = `${baseUrl}/chat/completions`;
  const timeoutMs =
    typeof options?.timeoutMs === "number" && Number.isFinite(options.timeoutMs)
      ? Math.max(1_000, Math.min(300_000, Math.floor(options.timeoutMs)))
      : 120_000;

  if (!apiKey) {
    console.error("[aiClient] OPENAI_API_KEY missing");
    return { ok: false, reason: "NOT_CONFIGURED" };
  }

  const responseFormat =
    options?.responseFormat ??
    (options?.guidedJson
      ? {
          type: "json_schema",
          json_schema: {
            name: "output",
            strict: true,
            schema: options.guidedJson,
          },
        }
      : undefined);

  const body = JSON.stringify({
    model,
    messages,
    max_tokens: maxTokens,
    temperature,
    ...(typeof options?.topP === "number" ? { top_p: options.topP } : {}),
    ...(Array.isArray(options?.stop) && options.stop.length ? { stop: options.stop } : {}),
    ...(responseFormat ? { response_format: responseFormat } : {}),
    ...(options?.extraBody || {}),
  });

  try {
    console.log(`[aiClient] Calling OpenAI chat completions at ${safeEndpointLabel(endpoint)} (model=${model})`);

    const resp = await fetchWithTimeout(
      endpoint,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body,
      },
      timeoutMs
    );

    if (!resp.ok) {
      const errorText = await resp.text().catch(() => "");
      console.error(`[aiClient] OpenAI API error: ${resp.status} ${String(errorText || "").slice(0, 500)}`);
      return {
        ok: false,
        reason: "HTTP_ERROR",
        httpStatus: resp.status,
        message: String(errorText || "").slice(0, 500),
      };
    }

    const data = await resp.json();
    const content = extractTextFromOpenAIResponse(data);
    if (!content) {
      console.error("[aiClient] Empty response from OpenAI");
      return { ok: false, reason: "EMPTY_OUTPUT" };
    }

    console.log(`[aiClient] Generated ${content.length} characters`);
    return {
      ok: true,
      content,
      jobId: typeof data?.id === "string" ? data.id : undefined,
      model: typeof data?.model === "string" ? data.model : model,
      usage: {
        inputTokens: typeof data?.usage?.prompt_tokens === "number" ? data.usage.prompt_tokens : undefined,
        outputTokens: typeof data?.usage?.completion_tokens === "number" ? data.usage.completion_tokens : undefined,
      },
    };
  } catch (err: any) {
    if (String(err?.name || "") === "AbortError") {
      console.error("[aiClient] OpenAI request timed out (AbortError)");
      return { ok: false, reason: "TIMEOUT", message: "LLM request timed out" };
    }

    console.error("[aiClient] OpenAI request failed:", err?.message || err);
    return { ok: false, reason: "EXCEPTION", message: String(err?.message || err) };
  }
}

export async function callLLM(
  messages: Message[],
  maxTokens = 4000,
  temperature = 0.7
): Promise<string | null> {
  const result = await callLLMResult(messages, maxTokens, temperature);
  return result.ok ? result.content : null;
}

// ---------------------------------------------------------------------------
// Tool calling (central assistant). OpenAI chat-completions message shapes.

export type ToolMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type ToolDefinition = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export type ToolCallResult =
  | {
      ok: true;
      content: string | null;
      toolCalls: ToolCall[];
      model: string;
      usage: { inputTokens?: number; outputTokens?: number };
    }
  | { ok: false; reason: LLMFailureReason; httpStatus?: number; message?: string };

/**
 * One chat-completions call with tools. Unlike callLLMResult it does not log an
 * AiRun itself: the assistant loop records each call so actions can link to it.
 */
export async function callLLMWithTools(
  messages: ToolMessage[],
  tools: ToolDefinition[],
  options: {
    maxTokens?: number;
    temperature?: number;
    /** "auto", "none", or the name of one tool the model must call. */
    toolChoice?: "auto" | "none" | { function: string };
    timeoutMs?: number;
  } = {}
): Promise<ToolCallResult> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return { ok: false, reason: "NOT_CONFIGURED" };
  const model = process.env.OPENAI_ASSISTANT_MODEL || process.env.OPENAI_MODEL || "gpt-4o-mini";
  const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");

  try {
    const resp = await fetchWithTimeout(
      `${baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages,
          ...(tools.length
            ? {
                tools,
                tool_choice: typeof options.toolChoice === "object"
                  ? { type: "function", function: { name: options.toolChoice.function } }
                  : options.toolChoice ?? "auto",
                parallel_tool_calls: typeof options.toolChoice !== "object",
              }
            : {}),
          max_tokens: options.maxTokens ?? 900,
          temperature: options.temperature ?? 0.2,
        }),
      },
      options.timeoutMs ?? 60_000
    );
    if (!resp.ok) {
      const errorText = await resp.text().catch(() => "");
      console.error(`[aiClient] tool call error: ${resp.status} ${errorText.slice(0, 300)}`);
      return { ok: false, reason: "HTTP_ERROR", httpStatus: resp.status, message: errorText.slice(0, 300) };
    }
    const data = await resp.json();
    const message = data?.choices?.[0]?.message ?? {};
    const toolCalls: ToolCall[] = Array.isArray(message.tool_calls)
      ? message.tool_calls.filter((call: any) => call?.type === "function" && typeof call?.function?.name === "string")
      : [];
    return {
      ok: true,
      content: typeof message.content === "string" ? stripThinkBlocks(message.content) : null,
      toolCalls,
      model: typeof data?.model === "string" ? data.model : model,
      usage: {
        inputTokens: typeof data?.usage?.prompt_tokens === "number" ? data.usage.prompt_tokens : undefined,
        outputTokens: typeof data?.usage?.completion_tokens === "number" ? data.usage.completion_tokens : undefined,
      },
    };
  } catch (err: any) {
    if (String(err?.name || "") === "AbortError") return { ok: false, reason: "TIMEOUT", message: "LLM request timed out" };
    return { ok: false, reason: "EXCEPTION", message: String(err?.message || err) };
  }
}
