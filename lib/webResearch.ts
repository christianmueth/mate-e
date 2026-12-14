import { logAiRunInBackground } from "@/lib/aiRuns";

/**
 * Internet research (build guide, high-priority features): the model searches the web
 * through OpenAI's web_search tool and every claim carries a source link. Findings with
 * no citation are not returned, so Mate-E never passes on unsourced "facts".
 */

export type Source = { url: string; title: string };
export type ResearchResult =
  | { ok: true; answer: string; sources: Source[] }
  | { ok: false; reason: "NOT_CONFIGURED" | "UNAVAILABLE" | "NO_SOURCES" | "FAILED"; message: string };

const RESEARCH_PROMPT = `You are Mate-E's research helper. Search the web and answer the question for the user's project.
- Be concise: at most 180 words, plain sentences or short "- " lines, no headings.
- Every factual claim must come from a page you found and be cited inline.
- Prefer recent, primary or official sources. Say plainly when sources disagree or when you could not find something.
- Do not give advice beyond what the sources support.`;

type ResponsesOutput = {
  output?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string; annotations?: Array<{ type?: string; url?: string; title?: string }> }>;
  }>;
  usage?: { input_tokens?: number; output_tokens?: number };
  model?: string;
};

function researchModel() {
  return process.env.OPENAI_RESEARCH_MODEL || "gpt-4.1-mini";
}

/** Web search needs OpenAI's own API (the Responses endpoint); other base URLs can't search. */
export function webResearchAvailable() {
  if (!process.env.OPENAI_API_KEY?.trim()) return false;
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  return base === "https://api.openai.com/v1" || Boolean(process.env.OPENAI_RESEARCH_BASE_URL);
}

/** Parse a Responses API result into the answer text and its cited sources (deduplicated). */
export function parseResearch(data: ResponsesOutput): { answer: string; sources: Source[] } {
  const parts: string[] = [];
  const sources = new Map<string, Source>();
  for (const item of data.output ?? []) {
    if (item.type !== "message") continue;
    for (const content of item.content ?? []) {
      if (content.type !== "output_text" || !content.text) continue;
      parts.push(content.text);
      for (const note of content.annotations ?? []) {
        if (note.type !== "url_citation" || !note.url || !/^https?:\/\//i.test(note.url)) continue;
        const url = note.url.replace(/[?&]utm_source=openai$/, "");
        if (!sources.has(url)) sources.set(url, { url, title: (note.title || new URL(url).hostname).slice(0, 200) });
      }
    }
  }
  return { answer: parts.join("\n").replace(/\*\*/g, "").trim(), sources: [...sources.values()].slice(0, 8) };
}

export async function researchWeb(
  question: string,
  options: { userId: string; projectId?: string | null; context?: string; trigger?: "chat" | "schedule" | "monitor"; timeoutMs?: number }
): Promise<ResearchResult> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return { ok: false, reason: "NOT_CONFIGURED", message: "Web research isn't set up." };
  if (!webResearchAvailable()) return { ok: false, reason: "UNAVAILABLE", message: "Web research needs the OpenAI API." };
  const base = (process.env.OPENAI_RESEARCH_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = researchModel();
  const input = [options.context ? `Project context (for relevance only, do not cite it):\n${options.context.slice(0, 1500)}\n` : "", `Question: ${question.slice(0, 600)}`].filter(Boolean).join("\n");
  let data: ResponsesOutput;
  try {
    const response = await fetch(`${base}/responses`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, instructions: RESEARCH_PROMPT, input, tools: [{ type: "web_search" }], max_output_tokens: 900 }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 45_000),
    });
    data = (await response.json().catch(() => ({}))) as ResponsesOutput;
    void logAiRunInBackground(
      { feature: "web_research", trigger: options.trigger ?? "chat", userId: options.userId, projectId: options.projectId ?? null },
      { model: data.model || model, ok: response.ok, inputTokens: data.usage?.input_tokens ?? null, outputTokens: data.usage?.output_tokens ?? null }
    ).catch(() => undefined);
    if (!response.ok) {
      console.error("[WebResearch] request failed:", response.status);
      return { ok: false, reason: "FAILED", message: "The web search didn't work. Try again." };
    }
  } catch (error) {
    console.error("[WebResearch] request failed:", error instanceof Error ? error.message : error);
    return { ok: false, reason: "FAILED", message: "The web search timed out. Try again." };
  }
  const parsed = parseResearch(data);
  if (!parsed.answer || !parsed.sources.length) {
    return { ok: false, reason: "NO_SOURCES", message: "I couldn't find sources for that. Try a more specific question." };
  }
  return { ok: true, ...parsed };
}

/** "Sources" list in markdown, for documents. */
export function sourcesMarkdown(sources: Source[]) {
  return sources.map((source, index) => `${index + 1}. [${source.title.replace(/[[\]]/g, "")}](${source.url})`).join("\n");
}
