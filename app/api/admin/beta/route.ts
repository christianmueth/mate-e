import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { canManageBeta, normalizeEmail } from "@/lib/beta";
import { approveTester } from "@/lib/betaEmails";
import { prisma } from "@/lib/db";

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

    return NextResponse.json({ ok: true, ...(await approveTester(email)) });
  } catch (error) {
    console.error("[AdminBeta] POST failed:", error);
    return NextResponse.json({ ok: false, error: "That didn't work. Please try again." }, { status: 500 });
  }
}
