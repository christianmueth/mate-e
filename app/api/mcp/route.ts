import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { cleanText, generateTaskPlan, MAX_GOAL_CHARS, takeAnonymousAllowance, visitorKey } from "@/lib/publicTaskPlan";
import { HOME_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

/**
 * Mate-E's public MCP server (Streamable HTTP, stateless). It offers the same free task list
 * generator as the homepage, needs no sign-in, and never reads or changes account data.
 */

export const runtime = "nodejs";
export const maxDuration = 60;

// AI apps often share IP addresses, so the per-address limit is higher than the homepage's.
const PER_ADDRESS_PER_DAY = Number(process.env.MCP_TASK_PLAN_PER_ADDRESS_PER_DAY) || 40;
const TOTAL_PER_DAY = Number(process.env.MCP_TASK_PLAN_PER_DAY) || 150;

// Safe for any origin: the endpoint is public and ignores cookies.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Protocol-Version, Mcp-Session-Id",
};

function failure(text: string) {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

function createServer(request: Request) {
  const server = new McpServer(
    { name: "mate-e", title: SITE_NAME, version: "1.0.0", websiteUrl: SITE_URL },
    { instructions: `${HOME_DESCRIPTION} Use create_task_plan when someone wants a goal broken into ordered tasks. Nothing is saved to a Mate-E account.` },
  );

  server.registerTool(
    "create_task_plan",
    {
      title: "Create a task plan",
      description: "Turns a goal into a short, ordered list of concrete tasks, sized to the goal (up to eight), each with a one-line note on how to do it. Free, with a daily limit. Does not save anything to a Mate-E account.",
      inputSchema: { goal: z.string().trim().min(3).max(MAX_GOAL_CHARS).describe("The goal to plan, in plain words, for example: Launch my own consulting business") },
      outputSchema: { title: z.string(), steps: z.array(z.object({ task: z.string(), detail: z.string() })) },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ goal }) => {
      try {
        const allowance = await takeAnonymousAllowance("mcp_task_plan", visitorKey(request), { perVisitor: PER_ADDRESS_PER_DAY, siteWide: TOTAL_PER_DAY });
        if (allowance !== "ok") return failure(`Today's free plans are used up. They reset at midnight UTC, or you can keep planning at ${SITE_URL}.`);
      } catch (error) {
        console.error("[mcp] rate limit check failed:", error instanceof Error ? error.message : error);
        return failure("The task planner isn't available right now. Please try again later.");
      }
      const result = await generateTaskPlan(cleanText(goal, MAX_GOAL_CHARS), null, "mcp_task_plan");
      if (!result.ok) return failure(result.error);
      const { title, steps } = result.plan;
      const text = [title, "", ...steps.map((step, index) => `${index + 1}. ${step.task}${step.detail ? `: ${step.detail}` : ""}`)].join("\n");
      return { content: [{ type: "text" as const, text }], structuredContent: { title, steps } };
    },
  );

  return server;
}

export async function POST(request: Request) {
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await createServer(request).connect(transport);
  const response = await transport.handleRequest(request);
  for (const [name, value] of Object.entries(CORS)) response.headers.set(name, value);
  return response;
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

/** Stateless: there is no server-to-client stream to open and no session to end. */
function methodNotAllowed() {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: "This is Mate-E's MCP server. Connect with an MCP client over Streamable HTTP (POST)." }, id: null },
    { status: 405, headers: { ...CORS, Allow: "POST, OPTIONS" } },
  );
}

export { methodNotAllowed as GET, methodNotAllowed as DELETE };
