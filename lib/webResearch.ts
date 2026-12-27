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
- First work out exactly what the question is about: the named product, company, person, place or topic, spelled exactly as the question spells it (hyphens, spaces, capitals and numbers matter: "Mate-E" is not "Matee" or "Mate"), and, from the project context, what it is (its industry, website, location).
- Search with exact names in quotes, and add what the subject is when the name alone is ambiguous. Search again with better words when the first results are about something else.
- Before using a page, check that it is about that same subject: the same name spelled the same way, and the same organization, product or topic the context describes. A similarly named company, product or person is a different subject: never use it. When you can't find pages about the exact subject, say so plainly instead.
- Prefer recent, primary or official sources (the subject's own site, government, standards bodies, established publications, research), then reputable press. Avoid content farms, SEO listicles, coupon or directory pages, forums and machine-written aggregator pages unless nothing better exists.
- Be concise: at most 180 words, plain sentences or short "- " lines, no headings.
- Every factual claim must come from a page you found and be cited inline. Spell names exactly as the question does. Say plainly when sources disagree.
- Do not give advice beyond what the sources support.`;

const VET_PROMPT = `You review the sources a web researcher used to answer a question, before the answer is used in someone's document. You get the question, background on the user's project, the answer (with its inline citations) and the numbered sources (title and address).
Keep a source only when:
- it is about the exact subject of the question: the same name spelled the same way (hyphens, spaces and capitals matter: "Mate-E" is not "Matee"), and the same organization, product, person or topic the question and background mean, not a similarly named one;
- it is trustworthy for what it is cited for: the subject's own site, official, government or research sources, established publications or reputable press; not content farms, SEO listicles, coupon or directory pages, or machine-written aggregators (keep one of those only when it is the only source for a plain fact and looks reliable);
- it actually bears on the question.
Then rewrite the answer using only what the kept sources support, keeping their inline citations as they are, spelling every name exactly as the question does, and saying plainly what couldn't be found. When no source is kept, the answer is "".
Reply with JSON only: {"keep": [source numbers], "answer": "...", "why": {"<number>": "a few words, for each source dropped"}}`;

type ResponsesOutput = {
  output?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string; annotations?: Array<{ type?: string; url?: string; title?: string }> }>;
  }>;
  usage?: { input_tokens?: number; output_tokens?: number };
  model?: string;
};

function researchModel() {
  return process.env.OPENAI_RESEARCH_MODEL || "gpt-4.1";
}

/**
 * Sources that are about a look-alike of a name the question spells with a hyphen or a space
 * inside a word ("Mate-E"): their title or address has the name run together ("matee") and not
 * the name itself. Returns the addresses to drop.
 */
export function lookAlikeSources(question: string, sources: Source[]) {
  const names = [...new Set(question.match(/\b[\p{L}\p{N}]+(?:[-.][\p{L}\p{N}]+)+\b/gu) ?? [])].filter((name) => /\p{L}/u.test(name) && !/^\d/.test(name) && !/^(e-mail|co-founder|real-time|step-by-step|follow-up|well-known|year-over-year|end-to-end|how-to|to-do|state-of-the-art)$/i.test(name) && !/\.(com|org|net|io|ai|co|app|dev)$/i.test(name));
  const drop: string[] = [];
  for (const source of sources) {
    const haystack = `${source.title} ${source.url}`.toLowerCase();
    for (const name of names) {
      const exact = name.toLowerCase();
      const joined = exact.replace(/[-.]/g, "");
      const spaced = exact.replace(/[-.]/g, " ");
      if (joined.length < 4) continue;
      if (new RegExp(`(^|[^\\p{L}\\p{N}])${joined}([^\\p{L}\\p{N}]|$)`, "u").test(haystack) && !haystack.includes(exact) && !haystack.includes(spaced)) { drop.push(source.url); break; }
    }
  }
  return drop;
}

/** The second look: sources about another subject, or not trustworthy, come off, and the answer keeps only what the rest support. Null when the review didn't come through. */
async function vetResearch(question: string, context: string | undefined, parsed: { answer: string; sources: Source[] }, removed: string[], settings: { base: string; apiKey: string; model: string; timeoutMs: number; run: Parameters<typeof logAiRunInBackground>[0] }) {
  if (settings.timeoutMs < 5_000) return null;
  const input = [
    context ? `Background on the user's project (for knowing what the subject is):\n${context.slice(0, 1500)}` : "",
    `Question: ${question.slice(0, 600)}`,
    `Answer:\n${parsed.answer.slice(0, 4000)}`,
    `Sources:\n${parsed.sources.map((source, at) => `${at + 1}. ${source.title} (${source.url})`).join("\n")}`,
    removed.length ? `Already removed, about a similarly named subject (take out every claim cited to them):\n${removed.map((address) => `- ${address}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
  try {
    const response = await fetch(`${settings.base}/responses`, {
      method: "POST",
      headers: { Authorization: `Bearer ${settings.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: settings.model, instructions: VET_PROMPT, input, text: { format: { type: "json_object" } }, max_output_tokens: 1200 }),
      signal: AbortSignal.timeout(settings.timeoutMs),
    });
    const data = (await response.json().catch(() => ({}))) as ResponsesOutput;
    void logAiRunInBackground({ ...settings.run, feature: "web_research_vet" }, { model: data.model || settings.model, ok: response.ok, inputTokens: data.usage?.input_tokens ?? null, outputTokens: data.usage?.output_tokens ?? null }).catch(() => undefined);
    if (!response.ok) return null;
    const text = (data.output ?? []).flatMap((item) => (item.type === "message" ? (item.content ?? []).map((part) => part.text ?? "") : [])).join("");
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { keep?: unknown; answer?: unknown; why?: unknown };
    if (!Array.isArray(json.keep) || typeof json.answer !== "string") return null;
    const keep = new Set(json.keep.map((value) => Math.round(Number(value))));
    const sources = parsed.sources.filter((_, at) => keep.has(at + 1));
    if (sources.length < parsed.sources.length) console.info("[WebResearch] sources dropped by the review:", JSON.stringify(json.why ?? {}).slice(0, 400));
    return { answer: json.answer.replace(/\*\*/g, "").trim(), sources };
  } catch {
    return null;
  }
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
  const started = Date.now();
  try {
    const response = await fetch(`${base}/responses`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, instructions: RESEARCH_PROMPT, input, tools: [{ type: "web_search" }], max_output_tokens: 1200 }),
      // Time is kept for the review of the sources after it.
      signal: AbortSignal.timeout(Math.max(10_000, (options.timeoutMs ?? 45_000) - 8_000)),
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
  let parsed = parseResearch(data);
  const noSources = { ok: false as const, reason: "NO_SOURCES" as const, message: "I couldn't find sources for that. Try a more specific question." };
  if (!parsed.answer || !parsed.sources.length) return noSources;
  // Pages about a look-alike name come off before anything else.
  const lookAlikes = lookAlikeSources(question, parsed.sources);
  if (lookAlikes.length) {
    console.info("[WebResearch] look-alike sources dropped:", lookAlikes.join(" "));
    parsed = { ...parsed, sources: parsed.sources.filter((source) => !lookAlikes.includes(source.url)) };
    if (!parsed.sources.length) return noSources;
  }
  // Then every source is reviewed, and the answer keeps only what the trustworthy, on-subject ones support.
  const reviewMs = Math.min(20_000, (options.timeoutMs ?? 45_000) - (Date.now() - started) - 1_000);
  const vetted = await vetResearch(question, options.context, parsed, lookAlikes, { base, apiKey, model, timeoutMs: reviewMs, run: { feature: "web_research", trigger: options.trigger ?? "chat", userId: options.userId, projectId: options.projectId ?? null } });
  if (vetted) {
    if (!vetted.answer || !vetted.sources.length) return noSources;
    parsed = vetted;
  } else if (lookAlikes.length) {
    // Without the review, an answer that leaned on a look-alike page can't be trusted as it is.
    return noSources;
  }
  return { ok: true, ...parsed };
}

/** "Sources" list in markdown, for documents. */
export function sourcesMarkdown(sources: Source[]) {
  return sources.map((source, index) => `${index + 1}. [${source.title.replace(/[[\]]/g, "")}](${source.url})`).join("\n");
}
