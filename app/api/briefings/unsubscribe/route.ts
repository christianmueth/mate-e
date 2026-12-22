import { prisma } from "@/lib/db";
import { verifyLink } from "@/lib/scheduledRuns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function unsubscribe(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("i") || "";
  if (!id || !verifyLink("unsubscribe", id, url.searchParams.get("t"))) return { ok: false as const };
  const instruction = await prisma.scheduledInstruction.findUnique({ where: { id }, select: { title: true, kind: true, userId: true } });
  await prisma.scheduledInstruction.updateMany({ where: { id }, data: { emailEnabled: false } });
  // Autopilot's emails include its "a goal is at risk" alerts.
  if (instruction?.kind === "autopilot") {
    const { updateSettings } = await import("@/lib/autopilot");
    await updateSettings(instruction.userId, { alerts: false }).catch(() => undefined);
  }
  return { ok: true as const, title: instruction?.title || "these emails" };
}

function page(title: string, message: string, status = 200) {
  return new Response(
    `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:60px auto;padding:0 16px;color:#0f172a"><h1 style="font-size:20px">${title}</h1><p style="line-height:1.6">${message}</p><p><a href="/do" style="color:#0e7490">Open Mate-E</a></p></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c] || c);

// GET (link in the email) and POST (one-click List-Unsubscribe) — stop emails for one
// scheduled instruction. Its in-app cards keep coming; it can be turned back on in Mate-E.
export async function GET(request: Request) {
  const result = await unsubscribe(request);
  if (!result.ok) return page("Link not valid", "This unsubscribe link is invalid or has expired. You can turn emails off on the Do page in Mate-E.", 400);
  return page("You're unsubscribed", `Mate-E won't email you "${escape(result.title)}" anymore. You'll still see it on your Do page, and you can turn emails back on there.`);
}

export async function POST(request: Request) {
  const result = await unsubscribe(request);
  return new Response(null, { status: result.ok ? 200 : 400 });
}
