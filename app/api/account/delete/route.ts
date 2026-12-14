import { NextResponse } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";
import { deleteUserData } from "@/lib/account";
import { revokeGoogleAccess } from "@/lib/googleCalendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DELETE_CONFIRMATION = "DELETE";

// POST /api/account/delete — { confirm: "DELETE" }. Cancels any subscription, deletes every
// project, goal, memory, capture and upload, revokes Google access, then the sign-in itself. Cannot be undone.
export async function POST(request: Request) {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return NextResponse.json({ ok: false, error: "Sign in to continue." }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.confirm !== DELETE_CONFIRMATION) {
    return NextResponse.json({ ok: false, error: `Type ${DELETE_CONFIRMATION} to confirm.` }, { status: 400 });
  }

  let warnings: string[] = [];
  let subscriptionCancelled = false;
  try {
    const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } });
    if (user) {
      const report = await deleteUserData(user.id);
      warnings = report.warnings;
      subscriptionCancelled = report.subscriptionCancelled;
    }
  } catch (error) {
    console.error("[Account] delete failed:", error instanceof Error ? error.message : error);
    const message = error instanceof Error && /subscription|Billing/.test(error.message) ? error.message : "Unable to delete your account right now. Nothing was deleted.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }

  // Revoke connected-account tokens (build guide, Feature 2), so Google no longer lists
  // Mate-E as having access. Deleting the sign-in below also drops Clerk's copy.
  await revokeGoogleAccess(clerkUserId);

  try {
    const client = await clerkClient();
    await client.users.deleteUser(clerkUserId);
  } catch (error) {
    // Data is already gone; a leftover sign-in holds nothing and starts empty if used again.
    console.error("[Account] Clerk user deletion failed:", error instanceof Error ? error.message : error);
    warnings.push("Your data was deleted, but your sign-in could not be removed. Contact support to finish.");
  }

  return NextResponse.json({ ok: true, subscriptionCancelled, warnings });
}
