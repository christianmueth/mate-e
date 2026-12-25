import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { safeTimeZone } from "@/lib/assistant/time";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { AUTO_KINDS, autopilotView, DOCUMENT_MODES, ensureAutopilot, SWITCHES, updateSettings, type AutoKind, type DocumentMode, type SettingsChange } from "@/lib/autopilot";
import { runInstruction } from "@/lib/scheduledRuns";
import { runAfterResponse, track } from "@/lib/analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_MANUAL_RUNS_PER_DAY = 5;

async function zoneFor(userId: string, request: Request) {
  const param = new URL(request.url).searchParams.get("tz");
  if (param) return safeTimeZone(param);
  const briefing = await prisma.scheduledInstruction.findFirst({ where: { userId, kind: "briefing", deletedAt: null }, select: { timeZone: true } });
  return safeTimeZone(briefing?.timeZone);
}

// GET /api/autopilot?tz=… — each goal's health and bottleneck, Autopilot's open and recent fixes,
// what it has learned, and its settings.
export async function GET(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const timeZone = await zoneFor(userId, request);
    await ensureAutopilot(userId, timeZone);
    return NextResponse.json({ ok: true, timeZone, ...(await autopilotView(userId, timeZone)) });
  } catch (error) {
    console.error("[Autopilot] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load Autopilot." }, { status: 500 });
  }
}

// POST /api/autopilot { action: "run" } — check every goal now (results in the app, no email).
export async function POST(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as { action?: unknown };
    if (body.action !== "run") return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
    const timeZone = await zoneFor(userId, request);
    const ensured = await ensureAutopilot(userId, timeZone);
    if (!ensured) return NextResponse.json({ ok: false, error: "Autopilot was removed. Turn it back on from Scheduled." }, { status: 404 });
    const instruction = await prisma.scheduledInstruction.findUniqueOrThrow({ where: { id: ensured.id }, include: { user: { select: { clerkUserId: true } } } });
    // Only checks the user started count: runs woken by events don't use up the limit.
    const recent = await prisma.analyticsEvent.count({ where: { userId, name: "autopilot_checked", createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
    if (recent >= MAX_MANUAL_RUNS_PER_DAY) return NextResponse.json({ ok: false, error: "Autopilot checked several times today already. It checks again tomorrow." }, { status: 429 });
    await track(userId, "autopilot_checked");
    const outcome = await runInstruction({ ...instruction, timeZone }, new Date(), { email: false });
    if (outcome.status === "FAILED") return NextResponse.json({ ok: false, error: "Autopilot couldn't finish that check. Try again in a moment." }, { status: 500 });
    // Drafts the check queued (a follow-up, steps that don't need a reply) start now, not at the next queue tick.
    runAfterResponse(async () => {
      const { processRecoveryQueue } = await import("@/lib/recovery");
      await processRecoveryQueue(35_000, userId);
    });
    return NextResponse.json({ ok: true, message: outcome.status === "SKIPPED" ? "Every goal is moving. Nothing needs fixing right now." : "Checked. Here is what Autopilot found." });
  } catch (error) {
    console.error("[Autopilot] run failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to check right now." }, { status: 500 });
  }
}

// PATCH /api/autopilot { auto?: { reschedule?, book_time?, new_date?, send_nudge?, send_reply?, send_outreach?: boolean }, recovery?, react?, alerts?, replies?, outreach?, fromEmail?: boolean, documents?: "off" | "weekly" | "check" } —
// which fixes Autopilot may make, and which emails it may send, without asking (all off until the user allows them), and its on-by-default switches.
export async function PATCH(request: Request) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const body = (await request.json().catch(() => ({}))) as { auto?: Record<string, unknown> } & Record<string, unknown>;
    const auto: Partial<Record<AutoKind, boolean>> = {};
    for (const kind of AUTO_KINDS) if (typeof body.auto?.[kind] === "boolean") auto[kind] = body.auto[kind] as boolean;
    const changes: SettingsChange = Object.keys(auto).length ? { auto } : {};
    for (const name of SWITCHES) if (typeof body[name] === "boolean") changes[name] = body[name] as boolean;
    if (DOCUMENT_MODES.includes(body.documents as DocumentMode)) changes.documents = body.documents as DocumentMode;
    if (!Object.keys(changes).length) return NextResponse.json({ ok: false, error: "Nothing to change." }, { status: 400 });
    return NextResponse.json({ ok: true, settings: await updateSettings(userId, changes) });
  } catch (error) {
    console.error("[Autopilot] PATCH failed:", error);
    return NextResponse.json({ ok: false, error: "Couldn't save that." }, { status: 500 });
  }
}
