import type { Metadata } from "next";
import Link from "next/link";
import { betaOpen } from "@/lib/beta";
import AuthResync from "@/components/AuthResync";
import FaqSection, { type FaqItem } from "@/components/FaqSection";
import FreeTaskListGenerator from "@/components/FreeTaskListGenerator";
import HomeClerkAuthControls from "@/components/HomeClerkAuthControls";
import ProductCarousel from "@/components/ProductCarousel";
import TimeSaved from "@/components/TimeSaved";
import ToggleSection from "@/components/ToggleSection";
import { WALKTHROUGH_STEPS, WORKFLOW_SLIDES } from "@/components/Walkthrough";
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


/** Facts about how Mate-E works, not measured averages. */
const NUMBERS = [
  { value: "1 search", text: "finds any document you\u2019ve saved" },
  { value: "24/7", text: "research keeps going while you\u2019re away" },
  { value: "0 emails", text: "sent without your OK" },
  { value: "6 jobs", text: "in one place, from first note to follow-up" },
];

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
    answer: "Mate-E is an AI personal assistant for work. You hand it a job, such as an email, a proposal, a research question or a slide deck, and it gives you a finished draft to check and change. It also plans your projects, tracks your tasks and helps you book time to do them, so everything stays in one workspace.",
  },
  {
    question: "What can an AI assistant do for my work?",
    answer: "Mate-E writes emails and client follow-ups, turns notes and files into proposals and reports, researches topics on the web with links to its sources, and builds presentations with speaker notes. You can edit all of it, and download documents as Word or PDF and slides as PowerPoint.",
  },
  {
    question: "How is Mate-E different from an AI chatbot?",
    answer: "A chatbot gives you an answer and leaves the rest to you. Mate-E saves the finished document, adds the tasks to your project, puts the work on your calendar and remembers what you decided, so the next job starts with that context. You can undo changes the assistant makes.",
  },
  {
    question: "Can Mate-E plan my projects and goals?",
    answer: "Yes. Name a goal and the AI project planner turns it into clear next steps, in order. You can set due dates, book time for each step, follow your progress and ask what to do next. To see how it works, try the free AI task list generator on this page. No signup is needed.",
  },
  {
    question: "Does Mate-E work with Google Calendar and Gmail?",
    answer: "Yes, both connect with Premium, and only if you choose to. Google Calendar sync works both ways, so work gets booked around your meetings. With Gmail, Mate-E notices when someone replies and drafts your follow-up when they go quiet. Nothing sends until you say so. The About page explains exactly how your Google data is used.",
  },
  {
    question: "Who is Mate-E for?",
    answer: "Consultants, freelancers and small business owners who do the client work and the admin themselves. If you write proposals, chase replies, prepare for meetings and keep several projects moving, Mate-E takes the first draft of that work off your plate.",
  },
  {
    question: "What happens to my data?",
    answer:
      "Mate-E does not sell your personal information or use it for advertising. You can download a copy of everything in your account, or delete your account, at any time from the Your data page.",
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
      <ToggleSection id="free-task-list-generator" title="Free AI Task List Generator" hint="Type a goal, get the steps. No signup needed.">
        <FreeTaskListGenerator workspaceHref={hasClerk ? "/sign-up" : "/do"} />
      </ToggleSection>

      <section className="mx-auto flex w-full max-w-5xl flex-col items-center gap-5 ai-card ai-ring rounded-[2.5rem] border border-teal-100 bg-white px-4 py-8 text-center shadow-[0_24px_80px_rgba(15,118,110,0.10)] sm:p-12">
        <HandOffScene />
        <p className="text-lg sm:text-2xl"><RobotText typed delay={1200} text="Ahoy, I'm Mate-E" /></p>
        <div className="space-y-3">
          <h1 className="ai-title mx-auto w-fit pb-1 text-4xl font-semibold tracking-tight sm:text-6xl">AI that does your work.</h1>
          <p className="mx-auto max-w-2xl text-base leading-7 text-slate-700 sm:text-xl">Hand it off. Get it back finished.</p>
          <p className="mx-auto max-w-2xl text-balance text-sm leading-6 text-slate-600 sm:text-base sm:leading-7">Mate-E is an AI personal assistant that writes your emails and documents, researches topics, builds presentations and plans your projects, all in one workspace.</p>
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

      <section aria-labelledby="how-it-works" className="w-full">
        <Reveal>
          <h2 id="how-it-works" className="mb-2 text-center text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">How Mate-E works: Do, Plan, Capture</h2>
          <p className="mx-auto mb-5 max-w-2xl text-balance text-center text-sm leading-6 text-slate-600 sm:text-base">One client proposal, from the first message to the finished slides.</p>
        </Reveal>
        <Reveal className="w-full">
          <ProductCarousel slides={WORKFLOW_SLIDES} label="How Mate-E works, step by step" />
        </Reveal>
      </section>

      <Link href="/about#walkthrough" className="ai-card glow-card flex items-center gap-3 rounded-full border border-teal-200 bg-white py-2.5 pl-2.5 pr-6 text-base font-semibold text-teal-950 shadow-sm">
        <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full bg-teal-600 text-white">
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor"><path d="M6 4.200v11.600a.8.8 0 0 0 1.200.7l9.300-5.800a.8.8 0 0 0 0-1.400L7.200 3.500a.8.8 0 0 0-1.200.7Z" /></svg>
        </span>
        Take the {WALKTHROUGH_STEPS}-step walkthrough
      </Link>

      <section aria-labelledby="time-saved" className="ai-card mx-auto w-full max-w-5xl rounded-[2rem] border border-teal-100 bg-white p-6 shadow-sm sm:p-10">
        <h2 id="time-saved" className="mb-7 text-center text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">A full workday back, every week</h2>
        <TimeSaved />
        <ul className="mt-9 grid grid-cols-2 gap-x-4 gap-y-6 border-t border-teal-100 pt-7 text-center lg:grid-cols-4">
          {NUMBERS.map((item) => (
            <li key={item.value}>
              <p className="text-2xl font-semibold tracking-tight text-teal-700 sm:text-3xl">{item.value}</p>
              <p className="mx-auto mt-1 max-w-48 text-balance text-sm leading-5 text-slate-700">{item.text}</p>
            </li>
          ))}
        </ul>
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
