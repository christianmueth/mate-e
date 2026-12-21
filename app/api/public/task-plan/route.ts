import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { safeUpsertUser } from "@/lib/db";
import { remainingAi } from "@/lib/entitlements";
import { cleanText, generateTaskPlan, MAX_GOAL_CHARS, takeAnonymousAllowance, visitorKey } from "@/lib/publicTaskPlan";

/**
 * The homepage's free AI task list generator. Signed-in users spend their account's daily
 * AI requests, like everywhere else in the app. Visitors need no account, so their calls are
 * capped: a few plans per visitor (hashed IP) and a site-wide ceiling per UTC day, both counted
 * from the "public_task_plan" analytics events, which are written before the model call.
 */

export const runtime = "nodejs";

const PER_VISITOR_PER_DAY = Number(process.env.PUBLIC_TASK_PLAN_PER_VISITOR_PER_DAY) || 3;
const SITE_WIDE_PER_DAY = Number(process.env.PUBLIC_TASK_PLAN_PER_DAY) || 300;

export async function POST(request: Request) {
  let goal = "";
  try {
    const body = await request.json();
    goal = cleanText(body?.goal, MAX_GOAL_CHARS + 1);
  } catch {
    return NextResponse.json({ error: "Send a goal to plan." }, { status: 400 });
  }
  if (goal.length < 3) {
    return NextResponse.json({ error: "Tell Mate-E what you want to accomplish." }, { status: 400 });
  }
  if (goal.length > MAX_GOAL_CHARS) {
    return NextResponse.json({ error: `Keep the goal under ${MAX_GOAL_CHARS} characters.` }, { status: 400 });
  }

  const clerkUserId = (await auth().catch(() => null))?.userId ?? null;
  const user = clerkUserId ? await safeUpsertUser(clerkUserId, { id: true }).catch(() => null) : null;
  if (user) {
    const allowance = await remainingAi(user.id).catch(() => null);
    if (!allowance) {
      return NextResponse.json({ error: "The generator isn't available right now. Please try again later." }, { status: 503 });
    }
    if (allowance.remaining <= 0) {
      return NextResponse.json(
        {
          error: allowance.premium
            ? `You've used today's ${allowance.limit} AI requests. They reset at midnight UTC.`
            : `You've used today's ${allowance.limit} AI requests on the free plan. Upgrade to Premium for more, or try again after midnight UTC.`,
          limit: "account",
        },
        { status: 429 },
      );
    }
    return respond(goal, user.id);
  }

  try {
    const allowance = await takeAnonymousAllowance("public_task_plan", visitorKey(request), { perVisitor: PER_VISITOR_PER_DAY, siteWide: SITE_WIDE_PER_DAY });
    if (allowance === "visitor") {
      return NextResponse.json(
        { error: `You've used today's ${PER_VISITOR_PER_DAY} free plans. Create a free Mate-E account to keep planning.`, limit: "visitor" },
        { status: 429 },
      );
    }
    if (allowance === "site") {
      return NextResponse.json(
        { error: "The free generator is busy today. Create a free Mate-E account to keep planning.", limit: "site" },
        { status: 429 },
      );
    }
  } catch (error) {
    // Without the database the limits can't be enforced, so don't spend on the model.
    console.error("[public-task-plan] rate limit check failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "The generator isn't available right now. Please try again later." }, { status: 503 });
  }

  return respond(goal, null);
}

async function respond(goal: string, userId: string | null) {
  const result = await generateTaskPlan(goal, userId);
  return result.ok ? NextResponse.json(result.plan) : NextResponse.json({ error: result.error }, { status: result.status });
}
