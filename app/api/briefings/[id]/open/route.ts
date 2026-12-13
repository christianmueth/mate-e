import { prisma } from "@/lib/db";
import { track } from "@/lib/analytics";
import { verifyLink } from "@/lib/scheduledRuns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

// GET /api/briefings/:id/open?t=... — the email's tracking pixel. Public; signed token.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const token = new URL(request.url).searchParams.get("t");
  if (verifyLink("open", id, token)) {
    const updated = await prisma.scheduledRun.updateMany({ where: { id, openedAt: null }, data: { openedAt: new Date() } }).catch(() => ({ count: 0 }));
    if (updated.count) {
      const run = await prisma.scheduledRun.findUnique({ where: { id }, select: { userId: true, kind: true } }).catch(() => null);
      if (run) void track(run.userId, "briefing_opened", { properties: { kind: run.kind, via: "email" } }).catch(() => undefined);
    }
  }
  return new Response(PIXEL, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0" } });
}
