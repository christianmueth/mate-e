// components/NavBar.tsx
"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import RobotText from "@/components/RobotText";

const NavBarClerkControls = dynamic(() => import("@/components/NavBarClerkControls"), {
  ssr: false,
});

export default function NavBar() {
  const hasClerk = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

  return (
    <header className="sticky top-0 z-50 border-b border-teal-100 bg-white/70 backdrop-blur-xl">
      <nav className="mx-auto max-w-6xl px-4 py-3 flex items-center justify-between">
        <Link href="/" className="text-xl leading-9">
          <RobotText text="Mate-E" />
        </Link>

        <div className="flex items-center gap-3">
          <Link href="/about" className="hidden text-sm text-slate-600 hover:text-teal-900 sm:inline">
            About
          </Link>
          {hasClerk ? null : (
            <Link href="/pricing" className="text-sm text-slate-600 hover:text-teal-900">
              Pricing
            </Link>
          )}
          <Link href="/support" className="hidden text-sm text-slate-600 hover:text-teal-900 sm:inline">
            Support
          </Link>
          {hasClerk ? (
            <NavBarClerkControls />
          ) : (
            <Link href="/do" className="text-sm px-3 py-1.5 nav-glow rounded-full bg-teal-700 text-white">
              Open Mate-E
            </Link>
          )}
        </div>
      </nav>
    </header>
  );
}
