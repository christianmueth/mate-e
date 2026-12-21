import { auth } from "@clerk/nextjs/server";
import { NextResponse, after } from "next/server";
import { betaOpen, betaStateFor, redeemBetaCode, requestBeta } from "@/lib/beta";
import { emailOwnerAboutRequest } from "@/lib/betaEmails";
import { getUserBillingState } from "@/lib/db";
import { getStripe } from "@/lib/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CODE_ERRORS = {
  invalid: "That code isn't valid. Check it and try again, or ask to join instead.",
  full: "That code has been used the maximum number of times. You can ask to join instead.",
  unverified: "Verify your email address first, then try again.",
};

// POST /api/beta — the signed-in user asks to join the beta program, or with { code } joins straight away.
export async function POST(request: Request) {
  try {
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
    if (!betaOpen()) return NextResponse.json({ ok: false, error: "The beta program isn't open right now." }, { status: 404 });

    const billing = await getUserBillingState(clerkUserId);
    if (!billing.userId || !billing.billingColumnsReady) return NextResponse.json({ ok: false, error: "Something went wrong. Please try again." }, { status: 503 });
    const user = { userId: billing.userId, clerkUserId };
    const state = await betaStateFor({ ...user, subscriptionStatus: billing.stripeSubscriptionStatus });
    if (state === "used") return NextResponse.json({ ok: false, error: "This account has already had Premium." }, { status: 409 });
    const { code } = (await request.json().catch(() => ({}))) as { code?: unknown };
    if (code !== undefined && state !== "approved") {
      const result = await redeemBetaCode(getStripe(), user, code);
      return result === "approved" ? NextResponse.json({ ok: true, state: "approved" }) : NextResponse.json({ ok: false, error: CODE_ERRORS[result] }, { status: 400 });
    }
    if (state === "none") {
      const tester = await requestBeta(user);
      if (!tester) return NextResponse.json({ ok: false, error: CODE_ERRORS.unverified }, { status: 400 });
      after(async () => {
        const result = await emailOwnerAboutRequest(tester);
        if (!result.ok) console.error("[Beta] request email failed:", result.reason);
      });
    }
    return NextResponse.json({ ok: true, state: state === "approved" ? "approved" : "pending" });
  } catch (error) {
    console.error("[Beta] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Couldn't send your request. Please try again." }, { status: 500 });
  }
}
