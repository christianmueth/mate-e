import { createHash } from "node:crypto";

/**
 * Accounts that get Premium features without a Stripe subscription.
 *
 * This repository is public, so addresses are listed as the SHA-256 of the lowercase email,
 * never as plain text. More can be added without a code change through the
 * COMPLIMENTARY_PREMIUM_EMAILS environment variable (comma-separated plain addresses).
 */
const COMPLIMENTARY_EMAIL_HASHES = new Set(["6f54b26c212afcc738c24f81380285a8d04dc580523541bb28be9be3f0063fa6"]);

const CACHE_MS = 10 * 60_000;
const CACHE_MAX = 5_000;
const cache = new Map<string, { at: number; value: boolean }>();

export function isComplimentaryEmail(email: string) {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  if (COMPLIMENTARY_EMAIL_HASHES.has(createHash("sha256").update(normalized).digest("hex"))) return true;
  return (process.env.COMPLIMENTARY_PREMIUM_EMAILS ?? "").split(",").some((item) => item.trim().toLowerCase() === normalized);
}

/** Only verified addresses count, so nobody gets access by typing in someone else's email. */
export async function hasComplimentaryPremium(clerkUserId: string | null | undefined) {
  if (!clerkUserId) return false;
  const cached = cache.get(clerkUserId);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  try {
    const { clerkClient } = await import("@clerk/nextjs/server");
    const user = await (await clerkClient()).users.getUser(clerkUserId);
    const value = user.emailAddresses.some(
      (address) => address.verification?.status === "verified" && isComplimentaryEmail(address.emailAddress)
    );
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(clerkUserId, { at: Date.now(), value });
    return value;
  } catch {
    return false;
  }
}
