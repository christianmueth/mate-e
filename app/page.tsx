import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import AuthResync from "@/components/AuthResync";
import FaqSection, { type FaqItem } from "@/components/FaqSection";
import FreeTaskListGenerator from "@/components/FreeTaskListGenerator";
import HomeClerkAuthControls from "@/components/HomeClerkAuthControls";
import ProductCarousel from "@/components/ProductCarousel";
import { PRODUCT_SLIDES } from "@/components/productSlides";
import { LegalLinks } from "@/components/LegalPage";
import Reveal from "@/components/Reveal";
import { HOME_DESCRIPTION, HOME_TITLE, PREMIUM_PRICE_LABEL, PREMIUM_PRICE_USD, SHARE_DESCRIPTION, SHARE_TITLE, shareMetadata, SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  alternates: { canonical: "/" },
  ...shareMetadata(SHARE_TITLE, SHARE_DESCRIPTION, "/"),
};


/** Static sample output, so the page shows what the generator does before anyone types. */
const EXAMPLE_PLAN = {
  goal: "Find three new consulting clients",
  steps: [
    "Define your ideal client profile",
    "Identify 20 prospective clients",
    "Draft personalized outreach emails",
    "Schedule discovery calls",
    "Track replies and follow up",
  ],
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
    answer:
      "Mate-E is a personal AI assistant for work. It turns your goals into projects and tasks, schedules focused work in the free gaps of your Google Calendar, tracks the clients and colleagues you are waiting on, and plans your day with a morning briefing.",
  },
  {
    question: "How does the free AI task list generator work?",
    answer:
      "Type a goal, such as \u201cLaunch my consulting business\u201d, and Mate-E returns an ordered task list sized to it, from one or two tasks for something small to eight for a big project, each with a one-line note on how to do it. No signup is needed. You can copy the list, download it as a PDF, or add the to-dos you want to your Mate-E goals, one by one or all at once.",
  },
  {
    question: "Is Mate-E free?",
    answer: `Yes. The free plan needs no credit card and includes the task list generator, projects, goals and a weekly briefing. Premium costs $${PREMIUM_PRICE_USD} a month and adds unlimited projects, more AI requests, two-way Google Calendar sync, Gmail follow-ups and a daily briefing. You can cancel any time.`,
  },
  {
    question: "Does Mate-E work with Google Calendar and Gmail?",
    answer:
      "Yes, if you choose to connect them. Mate-E books work blocks around your existing meetings, notices when someone you are waiting on replies, and drafts the follow-up for you. It never sends an email you have not reviewed and chosen to send.",
  },
  {
    question: "Who is Mate-E for?",
    answer:
      "Consultants, freelancers and small business owners who juggle client work, deadlines and follow-ups, and want one place to plan the work and make sure it gets done.",
  },
  {
    question: "What happens to my data?",
    answer:
      "Mate-E does not sell your personal information or use it for advertising. You can download a copy of everything in your account, or delete your account, at any time from the Your data page.",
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
    <main className="flex min-h-[calc(100vh-64px)] flex-col items-center justify-center gap-8 bg-[radial-gradient(circle_at_top,rgba(45,212,191,0.12),transparent_42%),linear-gradient(180deg,#f7fffd_0%,#ffffff_100%)] px-6 py-10">
      <section className="mx-auto flex w-full max-w-3xl flex-col items-center gap-5 rounded-[2.5rem] border border-teal-100 bg-white/88 p-8 text-center shadow-[0_24px_80px_rgba(15,118,110,0.10)] backdrop-blur sm:p-12">
        <Image
          src="/logo.png"
          alt="Mate-E logo"
          width={112}
          height={112}
          className="h-20 w-20 sm:h-28 sm:w-28"
          priority
        />
        <div className="space-y-3">
          <h1 className="text-3xl font-semibold tracking-tight text-teal-950 sm:text-5xl">Your Personal AI Assistant for Work</h1>
          <p className="mx-auto max-w-2xl text-base leading-7 text-slate-700 sm:text-lg">
            Plan projects, manage tasks, schedule your day and never lose track of a client follow-up.
          </p>
        </div>

        {hasClerk ? <AuthResync nextTarget={bouncedFrom} /> : null}

        <h2 id="free-task-list-generator" className="w-full border-t border-teal-100 pt-6 text-xl font-semibold tracking-tight text-teal-950 sm:text-2xl">
          Free AI Task List Generator
        </h2>

        <FreeTaskListGenerator
          workspaceHref={hasClerk ? "/sign-up" : "/do"}
          example={
            <Reveal effect="pop" className="pop-in mt-6">
              <details className="group">
                <summary className="glow-card flex cursor-pointer list-none items-center gap-4 rounded-[1.6rem] border border-teal-200 bg-white p-4 shadow-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-600 sm:p-5 [&::-webkit-details-marker]:hidden">
                  <span className="glow-card-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">
                      <path d="M12 3l1.8 5.2L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800L12 3Zm7 13v4m-2-2h4" />
                    </svg>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Example goal</span>
                    <span className="mt-0.5 block font-medium text-slate-900">{EXAMPLE_PLAN.goal}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-sm font-medium text-teal-700">
                    <span className="hidden sm:group-open:hidden sm:inline">See the plan</span>
                    <span className="hidden sm:group-open:inline">Hide</span>
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 transition-transform group-open:rotate-180 motion-reduce:transition-none">
                      <path d="m5 7.5 5 5 5-5" />
                    </svg>
                  </span>
                </summary>
                <div className="pop-open mt-3 rounded-[1.6rem] border border-teal-100 bg-teal-50/50 p-5 sm:p-6">
                  <h3 className="text-base font-semibold text-teal-950">Your AI-generated action plan</h3>
                  <ol className="mt-3 space-y-2">
                    {EXAMPLE_PLAN.steps.map((step, index) => (
                      <li key={step} className="flex gap-3 text-sm text-slate-700">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-100 text-xs font-semibold text-teal-800">
                          {index + 1}
                        </span>
                        {step}
                      </li>
                    ))}
                  </ol>
                </div>
              </details>
            </Reveal>
          }
        />

        <p className="text-sm text-slate-600">Free to start · Full workspace access for {PREMIUM_PRICE_LABEL}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {hasClerk ? (
            <HomeClerkAuthControls nextTarget={nextTarget} />
          ) : (
            <Link
              href="/do"
              className="rounded-full bg-teal-600 px-6 py-3 text-sm font-medium text-white hover:bg-teal-700"
            >
              Open Mate-E
            </Link>
          )}
        </div>
        <Link href="/about" className="text-sm font-medium text-teal-700 underline-offset-4 hover:text-teal-900 hover:underline">
          Explore the full AI workspace →
        </Link>
      </section>

      <Reveal className="w-full">
        <ProductCarousel slides={PRODUCT_SLIDES} label="What Mate-E does" />
      </Reveal>

      <Link href="/about" className="text-sm font-medium text-teal-700 underline underline-offset-4 hover:text-teal-900">
        See everything Mate-E does
      </Link>

      <Reveal effect="pop" className="w-full">
        <FaqSection id="home-faq" title="Frequently asked questions" items={HOME_FAQ} />
      </Reveal>

      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }} />

      <footer className="w-full pb-2">
        <LegalLinks showHome={false} />
        <p className="mt-2 text-center text-xs text-slate-400">© {new Date().getFullYear()} Mate-E</p>
      </footer>
    </main>
  );
}

function normalizeNextTarget(value: string | undefined) {
  const trimmed = String(value || "").trim();
  if (!trimmed.startsWith("/")) return "/do";
  if (trimmed.startsWith("//")) return "/do";
  return trimmed;
}
