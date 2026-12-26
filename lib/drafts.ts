import { prisma } from "@/lib/db";
import { callLLMResult } from "@/lib/aiClient";
import { buildAssistantContext } from "@/lib/assistant/context";
import { assignCaptureSlug, WORKSPACE_BRIEFING_CARD_QUESTION } from "@/lib/captures";
import { PRESENTATION_CARD_QUESTION, buildPresentation, presentationContext, PresentationError, savePresentation } from "@/lib/presentations";
import { captureHref, presentationHref } from "@/lib/routes";
import { researchWeb, sourcesMarkdown, type Source } from "@/lib/webResearch";
import { runAfterResponse, track } from "@/lib/analytics";
import { withSignature } from "@/lib/emailWriting";
import { fillRecipientName } from "@/lib/emailText";
import { senderName } from "@/lib/senderName";

/**
 * Document generation (build guide, high-priority features): "Draft this" on a goal sends
 * the project's context pack and a template to the model, optionally with cited web
 * research, and saves the result as a capture linked to the goal.
 */

export const DRAFT_TEMPLATES = {
  proposal: {
    label: "Proposal",
    guide: "A proposal: a one-line summary, the problem or opportunity, what you propose, scope and deliverables, timeline, price or resources if known (leave a [placeholder] otherwise), and next steps.",
  },
  plan: {
    label: "Plan",
    guide: "A plan: the goal and why it matters, milestones with rough dates, the first concrete steps, risks and how to handle them, and how progress will be measured.",
  },
  email: {
    label: "Email",
    guide: "An email, ready to send: after the \"#\" title, one line \"Subject: ...\", then the message itself as plain paragraphs (a greeting such as \"Hi [Name],\", no headings, bold or lists unless the content needs a list). Direct and specific: the first paragraph says what you want, with one clear ask and a reply-by date if it helps. End with a closing line that fits (\"Thanks,\", \"Best,\", \"Talk soon,\"…) and nothing after it: the sender's name is added automatically. Vary the greeting and use natural punctuation and sentence rhythm. No more than 180 words.",
  },
  checklist: {
    label: "Checklist",
    guide: "A checklist: grouped sections of short, verb-first items using \"- [ ] \" checkboxes, in the order they should be done.",
  },
  brief: {
    label: "Brief",
    guide: "A short brief: background, key facts, open questions and a recommendation.",
  },
  presentation: {
    label: "Presentation",
    guide: "A presentation that moves this goal forward: why it matters, the substance, and what happens next.",
  },
} as const;

export type DraftTemplate = keyof typeof DRAFT_TEMPLATES;

/** A valid address (and the name, if given) for an email draft's recipient. */
function recipientOf(to: unknown, name: unknown) {
  const email = typeof to === "string" ? to.trim().slice(0, 200) : "";
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return null;
  const clean = typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  return { email, name: clean && !clean.includes("@") ? clean : null };
}

export class DraftError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const WRITER_RULES = `You are Mate-E, writing a document for the user's goal. Write it ready to use, in the user's voice, specific to their project.
- Use the project facts given. Never invent names, numbers, prices, dates or commitments: write a [placeholder] instead.
- Markdown: "#" title first, then "##" sections, short paragraphs and "- " lists. No preamble or closing remarks about the document.
- If research findings are given, use them and cite them with their [n] numbers right after the claim. Do not cite anything else.
- Keep it as short as the template allows; most drafts fit on one page.`;

export type DraftResult = { deckId: string; slug: string | null; /** The saved draft's page. */ href: string; title: string; sources: Source[]; researchNote: string | null };

export async function draftDocument(
  userId: string,
  input: { goalId: string; template: DraftTemplate; notes?: string; research?: boolean; /** An email's recipient, when the user picked one. */ to?: string; contactName?: string; timeZone: string; trigger?: "chat" | "schedule" | "monitor"; /** false when the caller already counted the request (the assistant). */ countRequest?: boolean; /** How long a presentation may take in all (the chat assistant has less time than the Draft button). */ timeBudgetMs?: number }
): Promise<DraftResult> {
  const template = DRAFT_TEMPLATES[input.template];
  if (!template) throw new DraftError("Choose what to draft.");
  const goal = await prisma.planTask.findFirst({
    where: { id: input.goalId, userId, deletedAt: null },
    select: { id: true, title: true, description: true, dueAt: true, projectId: true, project: { select: { title: true, deletedAt: true } } },
  });
  if (!goal || goal.project.deletedAt) throw new DraftError("That goal no longer exists.", 404);
  const notes = (input.notes ?? "").trim().slice(0, 1500);
  const recipient = input.template === "email" ? recipientOf(input.to, input.contactName) : null;

  const context = await buildAssistantContext(userId, goal.projectId, input.timeZone, new Date(), { focusGoalId: goal.id });
  let sources: Source[] = [];
  let findings = "";
  let researchNote: string | null = null;
  // A presentation plans and runs its own research (several questions) in buildPresentation.
  if (input.research && input.template !== "presentation") {
    const question = `${goal.title}${notes ? ` — ${notes}` : ""}. What should someone know to write a good ${template.label.toLowerCase()} for this?`;
    const research = await researchWeb(question, { userId, projectId: goal.projectId, context: context.text, trigger: input.trigger ?? "chat", timeoutMs: 40_000 });
    if (research.ok) {
      sources = research.sources;
      findings = `Research findings (cite as [n]):\n${research.answer}\n\nSources:\n${research.sources.map((source, index) => `[${index + 1}] ${source.title} — ${source.url}`).join("\n")}`;
    } else {
      researchNote = research.message;
    }
  }

  const prompt = [
    `Template: ${template.label}. ${template.guide}`,
    `Goal: ${goal.title}${goal.dueAt ? ` (target ${goal.dueAt.toISOString().slice(0, 10)})` : ""}`,
    goal.description ? `Goal notes: ${goal.description.slice(0, 1500)}` : "",
    notes ? `What the user wants in it: ${notes}` : "",
    recipient ? `It's to: ${recipient.name ? `${recipient.name} <${recipient.email}>` : recipient.email}${recipient.name ? ` (greet them by first name, ${recipient.name.split(" ")[0]})` : ""}` : "",
    findings,
  ].filter(Boolean).join("\n\n");

  const tracked = () => {
    if ((input.trigger ?? "chat") === "chat" && input.countRequest !== false) {
      runAfterResponse(() => track(userId, "ai_request", { projectId: goal.projectId, properties: { feature: "draft_document", research: Boolean(input.research) } }));
    }
    runAfterResponse(() => track(userId, "document_drafted", { projectId: goal.projectId, properties: { template: input.template, research: Boolean(input.research), sources: sources.length } }));
  };

  if (input.template === "presentation") {
    try {
      // The goal's files and project context; research and pictures happen in buildPresentation.
      const { files, pictures } = await presentationContext(userId, goal.projectId, { goalId: goal.id, timeZone: input.timeZone }).catch(() => ({ files: "", pictures: [] }));
      const built = await buildPresentation({
        material: prompt, context: context.text, files, fileImages: pictures, fallbackTitle: goal.title, feature: "draft_document", trigger: input.trigger, userId, projectId: goal.projectId,
        timeoutMs: input.timeBudgetMs ?? (input.trigger && input.trigger !== "chat" ? 110_000 : 250_000),
      });
      const { title, presentation } = built;
      sources = built.sources;
      const saved = await savePresentation(userId, { title, presentation, projectId: goal.projectId, taskId: goal.id, source: "draft" });
      tracked();
      return { deckId: saved.id, slug: saved.slug, href: presentationHref(saved.id, saved.slug), title, sources, researchNote };
    } catch (error) {
      if (error instanceof PresentationError) throw new DraftError(error.message, error.status);
      throw error;
    }
  }

  const result = await callLLMResult(
    [
      { role: "system", content: WRITER_RULES },
      { role: "system", content: `Project context:\n${context.text}` },
      { role: "user", content: prompt },
    ],
    1800,
    0.5,
    { timeoutMs: 50_000, run: { feature: "draft_document", trigger: input.trigger ?? "chat", userId, projectId: goal.projectId } }
  );
  if (!result.ok) throw new DraftError("Mate-E couldn't write the draft right now. Try again in a moment.", 503);
  let body = result.content.trim().replace(/^```(?:markdown)?\s*/i, "").replace(/```\s*$/, "").trim();
  if (!body) throw new DraftError("The draft came back empty. Try again.", 502);
  const heading = body.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const title = (heading || `${template.label}: ${goal.title}`).slice(0, 160);
  if (input.template === "email") {
    body = withSignature(body, await senderName(userId));
    if (recipient) {
      body = fillRecipientName(body, recipient.name);
      // Kept with the draft so "Send as email" opens addressed to them.
      const toLine = `To: ${recipient.name ? `${recipient.name.replace(/[<>()"]/g, "")} (${recipient.email})` : recipient.email}`;
      body = /^[ \t>*_-]*\**[ \t]*subject[ \t]*:/im.test(body) ? body.replace(/^([ \t>*_-]*\**[ \t]*subject[ \t]*:)/im, `${toLine}\n$1`) : body;
    }
  }
  if (sources.length) body += `\n\n## Sources\n\n${sourcesMarkdown(sources)}`;

  const deck = await prisma.deck.create({
    data: {
      userId,
      projectId: goal.projectId,
      taskId: goal.id,
      title,
      source: "draft",
      cards: { create: { question: WORKSPACE_BRIEFING_CARD_QUESTION, answer: body } },
    },
    select: { id: true },
  });
  const slug = await assignCaptureSlug(userId, deck.id, title).catch(() => null);
  tracked();
  return { deckId: deck.id, slug, href: captureHref(deck.id, slug), title, sources, researchNote };
}

type GoalDraft = { id: string; title: string; href: string; kind: "document" | "presentation" };

/** Drafts written for these goals, newest first, for the Goals card. */
export async function draftsForGoals(userId: string, goalIds: string[]) {
  const byGoal = new Map<string, GoalDraft[]>();
  if (!goalIds.length) return byGoal;
  const decks = await prisma.deck.findMany({
    where: { userId, taskId: { in: goalIds } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, slug: true, title: true, taskId: true, cards: { where: { question: PRESENTATION_CARD_QUESTION }, take: 1, select: { id: true } } },
  });
  for (const deck of decks) {
    const list = byGoal.get(deck.taskId!) ?? [];
    const slides = deck.cards.length > 0;
    if (list.length < 3) list.push({ id: deck.id, title: deck.title, kind: slides ? "presentation" : "document", href: slides ? presentationHref(deck.id, deck.slug) : captureHref(deck.id, deck.slug) });
    byGoal.set(deck.taskId!, list);
  }
  return byGoal;
}
