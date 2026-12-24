"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { SignedIn, SignedOut, SignInButton, SignUpButton, UserButton } from "@clerk/nextjs";
import RepliesBadge from "@/components/RepliesBadge";

export default function NavBarClerkControls() {
  return (
    <>
      <SignedIn>
        <RepliesBadge />
      </SignedIn>

      <SignedIn>
        <Link href="/do" className="text-sm px-3 py-1.5 nav-glow rounded-full border border-teal-200 bg-white text-teal-900 md:hidden">
          Execute
        </Link>
      </SignedIn>

      <Suspense fallback={<SignedOutAuthButtons nextTarget="/do" />}>
        <SignedOutAuthButtonsFromLocation />
      </Suspense>

      <SignedIn>
        <Link href="/billing" className="text-sm px-3 py-1.5 nav-glow rounded-full border border-teal-200 bg-white text-teal-900">
          Billing
        </Link>
      </SignedIn>

      <SignedIn>
        <UserButton afterSignOutUrl="/">
          <UserButton.MenuItems>
            <UserButton.Link label="Your data" labelIcon={<DataIcon />} href="/account" />
          </UserButton.MenuItems>
        </UserButton>
      </SignedIn>
    </>
  );
}

function SignedOutAuthButtonsFromLocation() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const nextTarget = buildAuthRedirectTarget(pathname, searchParams);
  return <SignedOutAuthButtons nextTarget={nextTarget} />;
}

function SignedOutAuthButtons({ nextTarget }: { nextTarget: string }) {
  return (
    <SignedOut>
      {/* Visitors see what it costs before they sign up; signed in, Billing shows the same plans. */}
      <Link href="/pricing" className="text-sm text-slate-600 hover:text-teal-900">
        Pricing
      </Link>
      <SignInButton mode="modal" forceRedirectUrl={nextTarget} signUpForceRedirectUrl={nextTarget}>
        <button className="text-sm px-3 py-1.5 nav-glow rounded-full bg-teal-700 text-white">Sign in</button>
      </SignInButton>
      <SignUpButton mode="modal" forceRedirectUrl={nextTarget} signInForceRedirectUrl={nextTarget}>
        <button className="whitespace-nowrap text-sm px-3 py-1.5 nav-glow rounded-full border border-teal-200 bg-white text-teal-900"><span className="sm:hidden">Sign up</span><span className="hidden sm:inline">Create account</span></button>
      </SignUpButton>
    </SignedOut>
  );
}

function buildAuthRedirectTarget(
  pathname: string,
  searchParams: ReturnType<typeof useSearchParams>
) {
  if (pathname === "/") {
    const requestedTarget = searchParams.get("next");
    return normalizeNextTarget(requestedTarget);
  }

  const query = searchParams.toString();
  return normalizeNextTarget(query ? `${pathname}?${query}` : pathname);
}

function normalizeNextTarget(value: string | null | undefined) {
  const trimmed = String(value || "").trim();
  if (!trimmed.startsWith("/")) return "/do";
  if (trimmed.startsWith("//")) return "/do";
  return trimmed;
}

function DataIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <ellipse cx="8" cy="3.5" rx="5" ry="2" />
      <path d="M3 3.5v9c0 1.1 2.2 2 5 2s5-.9 5-2v-9M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" />
    </svg>
  );
}
