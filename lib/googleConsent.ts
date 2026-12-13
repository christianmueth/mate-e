"use client";

import type { UserResource } from "@clerk/types";

/**
 * Send the browser to Google's consent screen for these scopes, through Clerk. A Google
 * account that is already linked (for example by signing in with Google) is reauthorized
 * with the extra scopes; otherwise Google is linked to the signed-in account. Google returns
 * the user to `returnPath`. Tokens stay with Clerk.
 */
export async function startGoogleConsent(user: UserResource, scopes: string[], returnPath: string) {
  const redirectUrl = new URL(returnPath, window.location.origin).toString();
  const existing = user.externalAccounts.find((account) => account.provider === "google");
  const account = existing
    ? await existing.reauthorize({ redirectUrl, additionalScopes: scopes, oidcPrompt: "consent" })
    : await user.createExternalAccount({ strategy: "oauth_google", redirectUrl, additionalScopes: scopes, oidcPrompt: "consent" });
  const target = account.verification?.externalVerificationRedirectURL;
  if (!target) throw new Error("Google didn't return a consent page. Try again.");
  window.location.assign(target.href);
}

export function clerkErrorText(error: unknown) {
  const clerkError = error as { errors?: Array<{ longMessage?: string; message?: string }> };
  return clerkError?.errors?.[0]?.longMessage || clerkError?.errors?.[0]?.message || (error instanceof Error ? error.message : "Something went wrong.");
}
