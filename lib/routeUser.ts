import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { safeUpsertUser } from "@/lib/db";

/** The signed-in user's internal id for an API route, or null when signed out. */
export async function getRouteUserId() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return null;
  const user = await safeUpsertUser(clerkUserId, { id: true });
  return user?.id ?? null;
}

export function unauthorizedResponse() {
  return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });
}
