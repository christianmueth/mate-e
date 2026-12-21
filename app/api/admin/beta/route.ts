import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { betaOpen, canManageBeta, normalizeEmail } from "@/lib/beta";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/beta — { action: "approve" | "remove", email }. Owner only; others get a 404.
// Approving emails the tester (while the program is open). Removing never touches a trial already running.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!(await canManageBeta(clerkUserId))) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; email?: unknown };
    const email = normalizeEmail(body.email);
    if (!email) return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });

    if (body.action === "remove") {
      await prisma.betaTester.deleteMany({ where: { email, startedAt: null } });
      return NextResponse.json({ ok: true });
    }
    if (body.action !== "approve") return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });

    const existing = await prisma.betaTester.findUnique({ where: { email }, select: { approvedAt: true } });
    if (existing?.approvedAt) return NextResponse.json({ ok: true, emailed: false });
    await prisma.betaTester.upsert({ where: { email }, create: { email, approvedAt: new Date() }, update: { approvedAt: new Date() } });
    if (!betaOpen()) return NextResponse.json({ ok: true, emailed: false });

    const result = await sendEmail({
      to: email,
      subject: "Your Mate-E beta access is ready",
      html: `<p>Hi,</p><p>You're in. Your 30 days of Mate-E Premium are ready, free and with no credit card.</p><p><a href="${SITE_URL}/billing#beta">Start your 30 days</a></p><p>Sign in with this email address (${email.replace(/&/g, "&amp;")}). When the 30 days are over you go back to the free plan, and you won't be charged.</p><p>All I ask is for your honest feedback.</p><p>Christian, Mate-E</p>`,
    });
    if (!result.ok) console.error("[AdminBeta] email failed:", result.reason);
    return NextResponse.json({ ok: true, emailed: result.ok, ...(result.ok ? {} : { emailError: result.reason }) });
  } catch (error) {
    console.error("[AdminBeta] POST failed:", error);
    return NextResponse.json({ ok: false, error: "That didn't work. Please try again." }, { status: 500 });
  }
}
