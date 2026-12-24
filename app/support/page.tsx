import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import AiSurface from "@/components/AiSurface";
import { LEGAL_CONTACT, LegalLinks } from "@/components/LegalPage";
import { PREMIUM_PRICE_LABEL, shareMetadata } from "@/lib/site";

const TITLE = "Support and Contact | Mate-E";
const DESCRIPTION = "Get help with Mate-E: email the founder directly, manage or cancel your plan, export or delete your data, and see who builds Mate-E.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/support" },
  ...shareMetadata(TITLE, DESCRIPTION, "/support"),
};

const CARD = "ai-card rounded-[2rem] border border-teal-100 bg-white p-7 shadow-sm";

function Help({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white/90 p-5">
      <h3 className="text-base font-semibold text-slate-950">{title}</h3>
      <p className="mt-1.5 text-sm leading-6 text-slate-700 [&_a]:font-medium [&_a]:text-teal-700 [&_a]:underline [&_a]:underline-offset-4">{children}</p>
    </div>
  );
}

export default function SupportPage() {
  return (
    <AiSurface>
      <main className="min-h-[calc(100vh-64px)] px-4 py-10 sm:px-6 sm:py-14">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
          <header className="text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700">Support</p>
            <h1 className="ai-title mx-auto mt-2 w-fit pb-1 text-4xl font-semibold tracking-tight sm:text-5xl">How can we help?</h1>
            <p className="mx-auto mt-3 max-w-2xl text-base leading-7 text-slate-600">
              Mate-E is a small product built by a real person. Questions, bugs and ideas all go straight to the founder.
            </p>
          </header>

          <section aria-labelledby="contact" className={`${CARD} text-center`}>
            <h2 id="contact" className="text-xl font-semibold text-slate-950">Email support</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-700">
              Write from the email address you sign in with, so we can find your account. For a bug, say what you clicked and what happened, and add a screenshot if you can.
            </p>
            <a
              href={`mailto:${LEGAL_CONTACT}?subject=${encodeURIComponent("Mate-E support")}`}
              className="mt-5 inline-block break-all rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-6 py-3 text-sm font-medium text-white shadow-sm"
            >
              {LEGAL_CONTACT}
            </a>
          </section>

          <section aria-labelledby="team" className={`${CARD} flex flex-col items-center gap-6 sm:flex-row sm:items-start`}>
            <Image src="/founder.webp" alt="Christian Mueth, founder of Mate-E" width={341} height={341} className="h-28 w-28 shrink-0 rounded-full border-4 border-teal-100 object-cover" />
            <div className="text-center sm:text-left">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Who builds Mate-E</p>
              <h2 id="team" className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">Christian Mueth, founder</h2>
              <p className="mt-2 text-sm leading-6 text-slate-700">
                Virginia Tech engineer. Former JPMorgan Chase software engineer. Founder of{" "}
                <a href="https://muonmechatronics.com" className="font-medium text-teal-700 underline underline-offset-4 hover:text-teal-900">Muon Mechatronics</a>, the company that makes Mate-E.
              </p>
              <p className="mt-2 text-sm leading-6 text-slate-700">
                Christian designs, builds and supports Mate-E, so when you write in, you are talking to the person who can fix it.
              </p>
              <Link href="/about" className="mt-3 inline-block text-sm font-medium text-teal-700 underline underline-offset-4 hover:text-teal-900">More about Mate-E</Link>
            </div>
          </section>

          <section aria-labelledby="common">
            <h2 id="common" className="text-center text-xl font-semibold text-slate-950">Common questions</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Help title="What does it cost?">
                Mate-E is free to start, with no card needed. Premium is {PREMIUM_PRICE_LABEL}. See every limit side by side on the <Link href="/pricing">pricing page</Link>.
              </Help>
              <Help title="Change or cancel my plan">
                Open the <Link href="/billing">billing page</Link> while signed in and go to the secure Stripe portal from there. You can cancel at any time and keep Premium until the end of the period you paid for.
              </Help>
              <Help title="Export or delete my data">
                From the <Link href="/account">Your data</Link> page you can download everything in your account or delete it. The <Link href="/privacy">Privacy Policy</Link> explains what is kept and for how long.
              </Help>
              <Help title="Gmail and Google Calendar">
                You can disconnect either one at any time in Mate-E. Emails go out only when you send them, or when you have told Autopilot it may send follow-ups for you. Details are in the <Link href="/privacy">Privacy Policy</Link>.
              </Help>
            </div>
          </section>

          <footer className="pb-2 text-center">
            <LegalLinks />
          </footer>
        </div>
      </main>
    </AiSurface>
  );
}
