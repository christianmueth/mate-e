import { ABOUT_DESCRIPTION, HOME_DESCRIPTION, PREMIUM_PRICE_LABEL, SITE_NAME, SITE_URL } from "@/lib/site";

/**
 * /llms.txt (llmstxt.org): a short Markdown guide to the site for AI assistants and
 * AI search. Built from lib/site so the description and price stay in step with the pages.
 */

export const dynamic = "force-static";

export function GET() {
  const body = `# ${SITE_NAME}

> ${HOME_DESCRIPTION}

${SITE_NAME} is a personal AI assistant for work, made for consultants, freelancers and small business owners. It does the work, not just the planning: it writes emails and follow-ups, creates documents and proposals, researches topics on the web with cited sources, and builds presentations that download as PowerPoint. It also turns goals into projects and tasks, books time for them on your Google Calendar, tracks the people you are waiting on in Gmail, and plans your day with a morning briefing.

- Free plan: no credit card needed, including a free AI task list generator that needs no signup.
- Premium: ${PREMIUM_PRICE_LABEL}. Unlimited projects, more AI requests a day, two-way Google Calendar sync, Gmail follow-ups and a daily briefing. Cancel any time.

## Pages

- [Home and free AI task list generator](${SITE_URL}/): type a goal and get an ordered task list; copy it, download a PDF or add the to-dos to your goals.
- [About](${SITE_URL}/about): ${ABOUT_DESCRIPTION}
- [Pricing and plans](${SITE_URL}/billing): Free and Premium compared, with pricing questions answered.

## For AI assistants

- MCP server: ${SITE_URL}/api/mcp (Streamable HTTP, no sign-in). Its create_task_plan tool turns a goal into an ordered task list.

## Policies

- [Privacy Policy](${SITE_URL}/privacy): what Mate-E collects, how Google Calendar and Gmail data is used, and how to export or delete your data.
- [Terms of Service](${SITE_URL}/terms)
`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
