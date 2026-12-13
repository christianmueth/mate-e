import "server-only";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";
import { canUseGoogleCalendar } from "@/lib/googleCalendar";

/** The signed-in user, if they may use Google Calendar sync. */
export async function googleCalendarUser() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return { error: "Sign in to continue.", status: 401 } as const;
  if (!(await canUseGoogleCalendar(clerkUserId))) return { error: "Google Calendar isn't available for this account yet.", status: 403 } as const;
  const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } });
  if (!user) return { error: "Account not found.", status: 404 } as const;
  return { userId: user.id, clerkUserId } as const;
}
