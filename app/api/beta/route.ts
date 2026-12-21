import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { betaOpen, betaStateFor, requestBeta } from "@/lib/beta";
import { getUserBillingState } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/beta — the signed-in user asks to join the beta program.
export async function POST() {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    if (!betaOpen()) return NextResponse.json({ ok: false, error: "The beta program isn't open right now." }, { status: 404 });

    const billing = await getUserBillingState(clerkUserId);
    if (!billing.userId || !billing.billingColumnsReady) return NextResponse.json({ ok: false, error: "Something went wrong. Please try again." }, { status: 503 });
    const user = { userId: billing.userId, clerkUserId };
    const state = await betaStateFor({ ...user, subscriptionStatus: billing.stripeSubscriptionStatus });
    if (state === "used") return NextResponse.json({ ok: false, error: "This account has already had Premium." }, { status: 409 });
    if (state === "none" && !(await requestBeta(user))) {
      return NextResponse.json({ ok: false, error: "Verify your email address first, then try again." }, { status: 400 });
    }
    return NextResponse.json({ ok: true, state: state === "approved" ? "approved" : "pending" });
  } catch (error) {
    console.error("[Beta] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Couldn't send your request. Please try again." }, { status: 500 });
  }
}
