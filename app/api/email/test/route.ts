import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { track } from "@/lib/analytics";
import { hasComplimentaryPremium } from "@/lib/complimentaryAccess";
import { prisma, safeUpsertUser } from "@/lib/db";
import { emailAddressFor, emailSender, missingEmailSettings, sendEmail } from "@/lib/email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PER_HOUR = 10;

// POST /api/email/test — the site owner sends themselves an email and sees exactly why it
// failed if it did. Other accounts get a 404: the answer describes how the site is set up.
export async function POST() {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    const user = await safeUpsertUser(clerkUserId, { id: true, isInternal: true });
    if (!user) return NextResponse.json({ ok: false, error: "Storage is unavailable." }, { status: 503 });
    if (!user.isInternal && !(await hasComplimentaryPremium(clerkUserId))) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });

    const recent = await prisma.analyticsEvent.count({ where: { userId: user.id, name: "email_test_sent", createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
    if (recent >= MAX_PER_HOUR) return NextResponse.json({ ok: false, error: "That's enough tests for this hour." }, { status: 429 });

    // Only the scheduler sets lastRunAt, so it shows whether the scheduled jobs are running.
    const [to, lastRun] = await Promise.all([
      emailAddressFor(clerkUserId),
      prisma.scheduledInstruction.findFirst({ where: { lastRunAt: { not: null } }, orderBy: { lastRunAt: "desc" }, select: { lastRunAt: true } }),
    ]);
    const status = { missing: missingEmailSettings(), from: emailSender() || null, to, lastScheduledRunAt: lastRun?.lastRunAt?.toISOString() ?? null };
    if (!to) return NextResponse.json({ ok: false, error: "Your account has no email address.", ...status });
    const result = await sendEmail({
      to,
      subject: "Mate-E test email",
      html: "<p>This is a test from Mate-E. If you can read it, briefings and reminders can reach you.</p>",
    });
    if (!result.ok) {
      console.error("[EmailTest] failed:", result.reason);
      return NextResponse.json({ ok: false, error: result.reason, ...status });
    }
    await track(user.id, "email_test_sent");
    return NextResponse.json({ ok: true, ...status });
  } catch (error) {
    console.error("[EmailTest] POST failed:", error);
    return NextResponse.json({ ok: false, error: "The test couldn't run." }, { status: 500 });
  }
}
