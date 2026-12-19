import "server-only";
import { callLLMResult } from "@/lib/aiClient";
import { track } from "@/lib/analytics";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { cleanPrompt, EMAIL_DEPTH_RULES, EMAIL_SCOPE_RULES, withSignature } from "@/lib/emailWriting";
import { researchBlock, researchForEmail } from "@/lib/emailResearch";
import { senderName } from "@/lib/senderName";

export class EmailDraftError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const NEW_EMAIL_PROMPT = `You write an email for the user to send. They say who it's to and give a prompt: what the email should say. Turn it into a specific, natural email in their voice.
${EMAIL_DEPTH_RULES}
${EMAIL_SCOPE_RULES}
- If the user wants something from the recipient, ask for it plainly; give a reply-by day only when the prompt mentions one.
- A clear, specific subject line of at most 8 words, about the prompt's topic.
Return JSON: {"subject": "...", "body": "..."}`;

/** Mate-E drafts a new email (Do page, "Write an email"). The user reviews it before anything is sent. */
export async function draftNewEmail(userId: string, input: { to?: unknown; contactName?: unknown; about?: unknown }, timeZone: string) {
  const about = cleanPrompt(input.about);
  if (about.length < 3) throw new EmailDraftError("Say in a few words what the email is about.");
  const to = typeof input.to === "string" ? input.to.trim().slice(0, 200) : "";
  const name = typeof input.contactName === "string" ? input.contactName.trim().slice(0, 120) : "";
  const project = await getActiveWorkspaceProject(userId).catch(() => null);
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone });
  const [research, signature] = await Promise.all([researchForEmail(about, { userId, projectId: project?.id ?? null, today }), senderName(userId)]);

  const result = await callLLMResult(
    [
      { role: "system", content: NEW_EMAIL_PROMPT },
      {
        role: "user",
        content: [
          `To: ${name ? `${name} ` : ""}${to ? `<${to}>` : "(address not given)"}`,
          `What the email should say:\n${about}`,
          `Today: ${today}`,
          researchBlock(research),
        ].filter(Boolean).join("\n\n"),
      },
    ],
    1000,
    0.6,
    { responseFormat: { type: "json_object" }, timeoutMs: 28_000, run: { feature: "email_draft", userId, projectId: project?.id ?? null } }
  );
  if (!result.ok) throw new EmailDraftError("Couldn't draft that right now. Try again in a moment.", 503);
  let subject = "";
  let body = "";
  try {
    const parsed = JSON.parse(result.content) as { subject?: unknown; body?: unknown };
    subject = typeof parsed.subject === "string" ? parsed.subject.replace(/\s+/g, " ").trim().slice(0, 150) : "";
    body = typeof parsed.body === "string" ? parsed.body.replace(/\*\*/g, "").trim().slice(0, 4000) : "";
  } catch {
    // fall through
  }
  if (!body) throw new EmailDraftError("Couldn't draft that right now. Try again in a moment.", 503);
  body = withSignature(body, signature);
  void track(userId, "email_drafted", { projectId: project?.id }).catch(() => undefined);
  return { subject, body, sources: research.sources };
}
