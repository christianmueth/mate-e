import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { track } from "@/lib/analytics";
import { verifyLink } from "@/lib/scheduledRuns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/briefings/:id/go?t=...&to=/do?... — click tracking for links in emails, then a
// redirect into the app. Public; signed token; only same-site paths.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const url = new URL(request.url);
  const to = url.searchParams.get("to") || "/do";
  const safePath = to.startsWith("/") && !to.startsWith("//") && !to.startsWith("/\\") ? to : "/do";
  if (verifyLink("click", id, url.searchParams.get("t"))) {
    const now = new Date();
    const run = await prisma.scheduledRun.findUnique({ where: { id }, select: { userId: true, kind: true, clickedAt: true, openedAt: true } }).catch(() => null);
    if (run) {
      await prisma.scheduledRun.update({ where: { id }, data: { clickedAt: run.clickedAt ?? now, openedAt: run.openedAt ?? now } }).catch(() => undefined);
      void track(run.userId, "briefing_clicked", { properties: { kind: run.kind } }).catch(() => undefined);
    }
  }
  return NextResponse.redirect(new URL(safePath, url.origin), 302);
}
