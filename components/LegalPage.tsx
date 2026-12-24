import Link from "next/link";
import type { ReactNode } from "react";
import AiSurface from "@/components/AiSurface";

export const LEGAL_CONTACT = "christianmueth@muonmechatronics.com";
export const LEGAL_EFFECTIVE_DATE = "December 14, 2026";

/** Shared frame for the public Privacy Policy and Terms of Service pages. */
export default function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <AiSurface>
    <main className="min-h-screen px-4 py-16 text-slate-900 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl ai-card rounded-3xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
        <Link href="/" className="text-sm font-medium text-teal-700 hover:text-teal-900">← Mate-E home</Link>
        <h1 className="ai-title mt-4 w-fit pb-1 text-4xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-3 text-sm text-slate-500">Effective date: {LEGAL_EFFECTIVE_DATE}</p>
        <div className="mt-10 space-y-8 text-sm leading-7 text-slate-700 sm:text-base [&_a]:font-medium [&_a]:text-teal-700 [&_a]:underline [&_a]:underline-offset-4 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-slate-950 [&_li]:mt-2 [&_p]:mt-2 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-6">
          {children}
        </div>
        <LegalLinks className="mt-12 border-t border-slate-200 pt-6" />
      </div>
    </main>
    </AiSurface>
  );
}

export function LegalLinks({ className = "", showHome = true }: { className?: string; showHome?: boolean }) {
  return (
    <nav aria-label="Legal" className={`flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-slate-500 ${className}`}>
      {showHome ? <Link href="/" className="hover:text-slate-900">Home</Link> : null}
      <Link href="/about" className="hover:text-slate-900">About</Link>
      <Link href="/pricing" className="hover:text-slate-900">Pricing</Link>
      <Link href="/support" className="hover:text-slate-900">Support</Link>
      <Link href="/privacy" className="hover:text-slate-900">Privacy Policy</Link>
      <Link href="/terms" className="hover:text-slate-900">Terms of Service</Link>
    </nav>
  );
}
