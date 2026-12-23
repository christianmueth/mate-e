import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { safeTimeZone } from "@/lib/assistant/time";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { can, entitlementsFor } from "@/lib/entitlements";
import { hasComplimentaryPremium } from "@/lib/complimentaryAccess";
import { ensureWeeklyReview } from "@/lib/weeklyReview";
import { ensureAutopilot } from "@/lib/autopilot";
import { customInstructionLimit, emailDeliveryWorks, ensureBriefingInstruction, instructionForClient, runForClient } from "@/lib/scheduledRuns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/briefings?tz=America/Chicago — today's briefing and recent scheduled results
// for the Do page, plus the user's scheduled instructions. Creates the default morning
// briefing on first use and keeps its time zone in step with the browser.
export async function GET(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const tzParam = new URL(request.url).searchParams.get("tz");
    const zone = tzParam ? safeTimeZone(tzParam) : null;
    const briefing = await ensureBriefingInstruction(userId, zone);
    await ensureWeeklyReview(userId, zone ?? briefing.timeZone);
    await ensureAutopilot(userId, zone ?? briefing.timeZone);
    const since = new Date(Date.now() - 7 * 86_400_000);
    const [instructions, runs, limit, emailWorks] = await Promise.all([
      prisma.scheduledInstruction.findMany({ where: { userId, deletedAt: null, kind: { not: "briefing" } }, orderBy: { createdAt: "asc" } }),
      prisma.scheduledRun.findMany({
        where: { userId, dismissedAt: null, status: { in: ["READY", "FAILED"] }, createdAt: { gte: since } },
        orderBy: { createdAt: "desc" },
        take: 12,
      }),
      customInstructionLimit(userId),
      emailDeliveryWorks(),
    ]);
    const [dailyBriefing, { internal }, account] = await Promise.all([
      can(userId, "dailyBriefing"),
      entitlementsFor(userId),
      prisma.user.findUnique({ where: { id: userId }, select: { clerkUserId: true } }),
    ]);
    // Only the newest briefing matters, and only while it is from the last day.
    const latestBriefing = runs.find((run) => run.kind === "briefing" && Date.now() - run.createdAt.getTime() < 20 * 3_600_000);
    // Autopilot has its own card, which shows its fixes live.
    // Only results of schedules the user still has (a removed evening wrap-up stops showing).
    const listed = new Set(instructions.map((item) => item.id));
    const others = runs.filter((run) => run.kind !== "briefing" && run.kind !== "autopilot" && run.instructionId && listed.has(run.instructionId)).slice(0, 5);
    return NextResponse.json({
      ok: true,
      briefing: instructionForClient(briefing),
      instructions: instructions.map(instructionForClient),
      limit,
      emailWorks,
      // The site's own accounts can send themselves a test email (/api/email/test).
      canTestEmail: internal || (await hasComplimentaryPremium(account?.clerkUserId)),
      // "weekly": the plan sends the briefing on Mondays only.
      briefingFrequency: dailyBriefing ? "daily" : "weekly",
      runs: [...(latestBriefing ? [latestBriefing] : []), ...others].map(runForClient),
    });
  } catch (error) {
    console.error("[Briefings] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load your briefing." }, { status: 500 });
  }
}
