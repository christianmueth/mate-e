import type { Metadata } from "next";
import Link from "next/link";
import { betaOpen } from "@/lib/beta";
import AuthResync from "@/components/AuthResync";
import FaqSection, { type FaqItem } from "@/components/FaqSection";
import FreeTaskListGenerator from "@/components/FreeTaskListGenerator";
import HomeClerkAuthControls from "@/components/HomeClerkAuthControls";
import ProductCarousel from "@/components/ProductCarousel";
import { PRODUCT_SLIDES } from "@/components/productSlides";
import { LegalLinks } from "@/components/LegalPage";
import AiSurface from "@/components/AiSurface";
import { HandOffScene } from "@/components/Illustrations";
import RobotText from "@/components/RobotText";
import Reveal from "@/components/Reveal";
import { HOME_DESCRIPTION, HOME_TITLE, PREMIUM_PRICE_USD, SHARE_DESCRIPTION, SHARE_TITLE, shareMetadata, SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  alternates: { canonical: "/" },
  ...shareMetadata(SHARE_TITLE, SHARE_DESCRIPTION, "/"),
};


const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      description: HOME_DESCRIPTION,
    },
    // Not SoftwareApplication: Google requires real ratings or reviews for that type, and Mate-E
    // has none to show yet. Add it back (with genuine aggregateRating data) once it does.
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      logo: `${SITE_URL}/icon-512.png`,
      description: HOME_DESCRIPTION,
    },
  ],
};

const HOME_FAQ: FaqItem[] = [
  {
    question: "What is Mate-E?",
    answer: "A personal AI assistant that does the work with you: emails, documents, research and presentations, ready for your final look.",
  },
  {
    question: "Can Mate-E plan my projects and goals?",
    answer: "Yes. Name a goal and you get clear next steps, in order, with time set aside to finish them.",
  },
  {
    question: "Does Mate-E work with Google Calendar and Gmail?",
    answer: "Yes. Work gets booked around your meetings, and follow-ups are drafted when someone goes quiet. Nothing sends until you say so.",
  },
  {
    question: "Is Mate-E free?",
    answer: `Yes, free to start with no credit card. Premium is $${PREMIUM_PRICE_USD} a month, and you can cancel any time.`,
  },
];

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const resolvedSearchParams = await searchParams;
  const nextTarget = normalizeNextTarget(resolvedSearchParams.next);
  // Set only when the server just sent the visitor here from a signed-in page.
  const bouncedFrom = resolvedSearchParams.next ? nextTarget : null;
  const hasClerk = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

  return (
    <AiSurface>
    <main className="flex min-h-[calc(100vh-64px)] flex-col items-center justify-center gap-8 px-6 py-10">
      <section className="mx-auto flex w-full max-w-5xl flex-col items-center gap-5 ai-card ai-ring rounded-[2.5rem] border border-teal-100 bg-white px-4 py-8 text-center shadow-[0_24px_80px_rgba(15,118,110,0.10)] sm:p-12">
        <HandOffScene />
        <p className="text-lg sm:text-2xl"><RobotText typed delay={1200} text="Ahoy, I'm Mate-E" /></p>
        <div className="space-y-3">
          <h1 className="ai-title mx-auto w-fit pb-1 text-4xl font-semibold tracking-tight sm:text-6xl">AI that does your work.</h1>
          <p className="mx-auto max-w-2xl text-base leading-7 text-slate-700 sm:text-xl">Hand it off. Get it back finished.</p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          {hasClerk ? (
            <HomeClerkAuthControls nextTarget={nextTarget} startLabel="Get started for free" />
          ) : (
            <Link href="/do" className="rounded-full bg-teal-600 px-6 py-3 text-sm font-medium text-white hover:bg-teal-700">
              Get started for free
            </Link>
          )}
        </div>
        {betaOpen() ? (
          <Link href="/billing#beta" className="rounded-full border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-medium text-teal-900 hover:bg-teal-100">
            Become a beta tester: 30 days free →
          </Link>
        ) : null}

        {hasClerk ? <AuthResync nextTarget={bouncedFrom} /> : null}
      </section>

      <Reveal className="w-full">
        <ProductCarousel slides={PRODUCT_SLIDES} label="What Mate-E does for you" />
      </Reveal>

      <section aria-labelledby="free-task-list-generator" className="ai-card mx-auto flex w-full max-w-3xl flex-col gap-5 rounded-[2rem] border border-teal-100 bg-white p-6 text-center shadow-sm sm:p-10">
        <h2 id="free-task-list-generator" className="scroll-mt-24 text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">
          Free AI Task List Generator
        </h2>
        <FreeTaskListGenerator workspaceHref={hasClerk ? "/sign-up" : "/do"} />
      </section>

      <Reveal effect="pop" className="w-full">
        <FaqSection id="home-faq" title="Frequently asked questions" items={HOME_FAQ} />
      </Reveal>

      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }} />

      <footer className="w-full pb-2">
        <LegalLinks showHome={false} />
        <p className="mt-2 text-center text-xs text-slate-400">© {new Date().getFullYear()} Mate-E</p>
      </footer>
    </main>
    </AiSurface>
  );
}

function normalizeNextTarget(value: string | undefined) {
  const trimmed = String(value || "").trim();
  if (!trimmed.startsWith("/")) return "/do";
  if (trimmed.startsWith("//")) return "/do";
  return trimmed;
}
