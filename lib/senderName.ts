import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";

/**
 * The user's name for signing drafted emails: the account's first and last name, else the
 * name on their Google account. Null when the account has none (the email ends at its sign-off).
 */
export async function senderName(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { clerkUserId: true } }).catch(() => null);
  if (!user?.clerkUserId) return null;
  try {
    const account = await (await clerkClient()).users.getUser(user.clerkUserId);
    const join = (first?: string | null, last?: string | null) => [first, last].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    const google = account.externalAccounts?.find((item) => item.provider === "oauth_google" || item.provider === "google");
    const name = join(account.firstName, account.lastName) || join(google?.firstName, google?.lastName);
    return name ? name.slice(0, 80) : null;
  } catch {
    return null;
  }
}
