import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import HomeClerkAuthControls from "@/components/HomeClerkAuthControls";
import ProductCarousel from "@/components/ProductCarousel";
import { PRODUCT_SLIDES } from "@/components/productSlides";
import { LegalLinks } from "@/components/LegalPage";
import AiSurface from "@/components/AiSurface";
import AnimatedLogo from "@/components/AnimatedLogo";
import { CalendarScene, ConsultantScene, FreelancerScene, InboxScene, SmallBusinessScene } from "@/components/Illustrations";
import RobotText from "@/components/RobotText";
import Reveal from "@/components/Reveal";
import { ABOUT_DESCRIPTION, ABOUT_TITLE, PREMIUM_PRICE_USD, shareMetadata } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: ABOUT_TITLE },
  description: ABOUT_DESCRIPTION,
  alternates: { canonical: "/about" },
  ...shareMetadata(ABOUT_TITLE, ABOUT_DESCRIPTION, "/about"),
};

const AUDIENCES = [
  { title: "Consultants", benefit: "Win the room.", scene: <ConsultantScene /> },
  { title: "Freelancers", benefit: "Finish early.", scene: <FreelancerScene /> },
  { title: "Small businesses", benefit: "Look bigger than you are.", scene: <SmallBusinessScene /> },
];

const INTEGRATIONS = [
  { id: "google-calendar", title: "Google Calendar", benefit: "Work that fits around your meetings.", scene: <CalendarScene /> },
  { id: "gmail", title: "Gmail", benefit: "Know who\u2019s replied, with your answer drafted.", scene: <InboxScene /> },
];

export default function AboutPage() {
  const hasClerk = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

  return (
    <AiSurface>
    <main className="px-4 py-10 sm:px-6 sm:py-14">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 sm:gap-14">
        <section className="mx-auto flex w-full max-w-3xl flex-col items-center gap-5 ai-card ai-ring rounded-[2.5rem] border border-teal-100 bg-white p-7 text-center shadow-[0_24px_80px_rgba(15,118,110,0.10)] sm:p-12">
          <AnimatedLogo className="w-52 sm:w-72" />
          <p className="text-lg sm:text-2xl"><RobotText typed delay={1200} text="Ahoy, I'm Mate-E" /></p>
          <h1 className="ai-title pb-1 text-3xl font-semibold tracking-tight sm:text-5xl">From idea to finished work, with AI.</h1>
          <p className="text-balance text-base leading-7 text-slate-700 sm:text-xl">Less busywork. More of what you&rsquo;re good at.</p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {hasClerk ? (
              <HomeClerkAuthControls nextTarget="/do" startLabel="Get started" />
            ) : (
              <Link href="/do" className="rounded-full bg-teal-600 px-6 py-3 text-sm font-medium text-white hover:bg-teal-700">
                Get started
              </Link>
            )}
          </div>
        </section>

        <section aria-labelledby="who-we-serve">
          <Reveal>
            <h2 id="who-we-serve" className="text-center text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">Made for people who do it all</h2>
          </Reveal>
          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {AUDIENCES.map((audience, index) => (
              <Reveal key={audience.title} effect="pop" delay={index * 120}>
                <PictureCard {...audience} />
              </Reveal>
            ))}
          </div>
        </section>

        <Reveal>
          <ProductCarousel slides={PRODUCT_SLIDES} label="A closer look at Mate-E" />
        </Reveal>

        <section aria-labelledby="integrations">
          <Reveal>
            <h2 id="integrations" className="text-center text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">Works with what you use</h2>
          </Reveal>
          <div className="mx-auto mt-6 grid max-w-4xl gap-5 sm:grid-cols-2">
            {INTEGRATIONS.map((item, index) => (
              <Reveal key={item.id} effect="pop" delay={index * 120}>
                <PictureCard {...item} />
              </Reveal>
            ))}
          </div>
        </section>

        <Reveal className="mx-auto grid w-full max-w-4xl gap-5 sm:grid-cols-2">
          <section aria-labelledby="pricing" className="ai-card glow-card flex h-full flex-col items-center justify-center rounded-[2rem] border border-teal-100 bg-white p-7 text-center shadow-sm">
            <h2 id="pricing" className="ai-title w-fit pb-1 text-3xl font-semibold tracking-tight sm:text-4xl">Free to start</h2>
            <p className="mt-1 text-sm text-slate-700">Premium is ${PREMIUM_PRICE_USD} a month</p>
            <Link href="/billing" className="mt-4 text-sm font-medium text-teal-700 underline underline-offset-4 hover:text-teal-900">See plans</Link>
          </section>
          <section aria-labelledby="founder" className="ai-card glow-card flex h-full flex-col items-center justify-center rounded-[2rem] border border-teal-100 bg-white p-7 text-center shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Meet the founder</p>
            <h2 id="founder" className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">Christian Mueth</h2>
            <p className="mt-2 text-sm leading-6 text-slate-700">Virginia Tech engineer. Former JPMorgan Chase software engineer. Founder of Muon Mechatronics.</p>
          </section>
        </Reveal>

        <Reveal>
        <section className="flex flex-col items-center ai-card ai-ring gap-4 rounded-[2rem] border border-teal-100 bg-white p-7 text-center shadow-sm">
          <h2 className="text-xl font-semibold text-teal-950 sm:text-2xl">Ready to hand off some work?</h2>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {hasClerk ? (
              <HomeClerkAuthControls nextTarget="/do" startLabel="Get started" />
            ) : (
              <Link href="/do" className="rounded-full bg-teal-600 px-6 py-3 text-sm font-medium text-white hover:bg-teal-700">
                Get started
              </Link>
            )}
          </div>
        </section>
        </Reveal>

        <footer className="pb-2">
          <LegalLinks />
          <p className="mt-2 text-center text-xs text-slate-400">© {new Date().getFullYear()} Mate-E</p>
        </footer>
      </div>
    </main>
    </AiSurface>
  );
}

/** The picture says it; the words are a name and what you gain. */
function PictureCard({ id, title, benefit, scene }: { id?: string; title: string; benefit: string; scene: ReactNode }) {
  return (
    <div className="ai-card glow-card h-full overflow-hidden rounded-[1.75rem] border border-teal-100 bg-white text-center shadow-sm">
      {scene}
      <div className="px-5 pb-6 pt-4">
        <h3 id={id} className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">{title}</h3>
        <p className="mt-1 text-xl font-semibold leading-snug tracking-tight text-teal-950">{benefit}</p>
      </div>
    </div>
  );
}
