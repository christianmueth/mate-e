"use client";

import { useEffect, useState } from "react";
import { useAuth, useClerk } from "@clerk/nextjs";

const ATTEMPT_KEY = "mate-e:auth-resync";
const RETRY_WINDOW_MS = 30_000;

/**
 * The server sends signed-out visitors to "/?next=<page>". If the browser is signed in when that
 * happens, the server read a stale session cookie (seen right after deleting an account and signing
 * up again). A full page load lets Clerk refresh the session, so retry the page once that way; if it
 * bounces again, offer a clean sign-out instead of leaving the visitor stuck on the home page.
 */
export default function AuthResync({ nextTarget }: { nextTarget: string | null }) {
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    if (!nextTarget || !isLoaded || !isSignedIn) return;
    let lastAttempt = 0;
    try {
      lastAttempt = Number(window.sessionStorage.getItem(ATTEMPT_KEY) || 0);
    } catch {}
    if (Date.now() - lastAttempt < RETRY_WINDOW_MS) {
      setStuck(true);
      return;
    }
    try {
      window.sessionStorage.setItem(ATTEMPT_KEY, String(Date.now()));
    } catch {}
    window.location.replace(nextTarget);
  }, [isLoaded, isSignedIn, nextTarget]);

  if (!stuck) return null;

  async function restart() {
    try {
      window.sessionStorage.removeItem(ATTEMPT_KEY);
    } catch {}
    try {
      await signOut();
    } catch {}
    window.location.replace("/");
  }

  return (
    <div role="alert" className="w-full max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm text-amber-950">
      <p className="font-medium">We couldn&rsquo;t confirm your sign-in.</p>
      <p className="mt-1">This can happen right after deleting an account and creating a new one. Sign out, then sign in again.</p>
      <button type="button" onClick={() => void restart()} className="mt-2 rounded-full bg-amber-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-amber-950">
        Sign out and try again
      </button>
    </div>
  );
}
