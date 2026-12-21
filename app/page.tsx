import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import AuthResync from "@/components/AuthResync";
import FaqSection, { type FaqItem } from "@/components/FaqSection";
import FreeTaskListGenerator from "@/components/FreeTaskListGenerator";
import HomeClerkAuthControls from "@/components/HomeClerkAuthControls";
import { LegalLinks } from "@/components/LegalPage";
import { HOME_DESCRIPTION, HOME_TITLE, PREMIUM_PRICE_LABEL, PREMIUM_PRICE_USD, SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: HOME_TITLE, description: HOME_DESCRIPTION, url: "/" },
};

/** The homepage's product sections, one H2 each: what it does, an example, and a real screenshot. */
const PRODUCT_SECTIONS = [
  {
    id: "ai-project-planner",
    title: "AI Project Planner & Task Manager",
    body: "Keep every project, goal and to-do in one place. Mate-E is an AI project planner that breaks big goals into clear next steps, and an AI task manager that adds, moves and prioritizes tasks for you when you ask in plain words. Each project remembers its own notes and decisions, so you never have to re-explain the context.",
    example: "Ask \u201cWhat should I do next?\u201d and Mate-E looks at your goals and deadlines, picks the next task, and can book time for it, with Undo on every change.",
    image: {
      src: "/screenshots/ai-project-planner-task-manager.png",
      width: 1897,
      height: 937,
      alt: "Mate-E Do page: the AI assistant with quick actions like Brainstorm ideas, What should I do next? and Plan this week, next to the project's goals list",
    },
  },
  {
    id: "ai-calendar-assistant",
    title: "AI Calendar Assistant & Daily Planner",
    body: "Turn plans into time on your calendar. The AI calendar assistant finds free slots in your working hours around your meetings and books focused work before your deadlines. It connects with Google Calendar both ways, and as a daily planner it sends a morning briefing that puts your top priorities on the day.",
    example: "Tell Mate-E the final report needs three hours by Friday at 5 PM. It suggests blocks that avoid your meetings, you adjust any of them, and they go on your calendar.",
    image: {
      src: "/screenshots/ai-calendar-assistant-week-view.png",
      width: 1912,
      height: 1011,
      alt: "Mate-E calendar in week view, with Day, Week and Month views, a Connect Google Calendar button and a filter for each project",
    },
  },
  {
    id: "ai-email-assistant",
    title: "AI Email Assistant & Client Follow-Up Tracker",
    body: "Write emails in your own voice and never lose track of a reply. The AI email assistant drafts messages from a few points, and the client follow-up tracker watches Gmail for answers from the people you are waiting on, tells you when they reply, and drafts the nudge when it\u2019s your turn.",
    example: "Send a proposal and add \u201cremind me if they don\u2019t reply.\u201d If the client hasn\u2019t answered by then, Mate-E reminds you with a follow-up email ready to review and send.",
    image: {
      src: "/screenshots/ai-email-assistant-follow-ups.png",
      width: 1912,
      height: 1012,
      alt: "Mate-E email panel with a Write an email button and a Waiting on list for client follow-ups, above background research jobs and the morning briefing schedule",
    },
  },
];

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
      "Type a goal, such as \u201cLaunch my consulting business\u201d, and Mate-E returns five to eight ordered tasks, each with a one-line note on how to do it. No signup is needed. You can copy the list, download it as a PDF, or add every to-do to your Mate-E goals with one click.",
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
            <section aria-labelledby="example-plan" className="mt-6 rounded-[1.6rem] border border-slate-200 bg-slate-50/70 p-5 sm:p-6">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Example goal</p>
              <p className="mt-1 font-medium text-slate-900">{EXAMPLE_PLAN.goal}</p>
              <h3 id="example-plan" className="mt-4 text-base font-semibold text-teal-950">Your AI-generated action plan</h3>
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
            </section>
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

      {PRODUCT_SECTIONS.map((section) => (
        <section
          key={section.id}
          aria-labelledby={section.id}
          className="mx-auto w-full max-w-5xl overflow-hidden rounded-[2rem] border border-teal-100 bg-white/90 shadow-sm"
        >
          <div className="p-6 sm:p-8">
            <h2 id={section.id} className="text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">{section.title}</h2>
            <p className="mt-3 max-w-3xl text-base leading-7 text-slate-700">{section.body}</p>
            <p className="mt-4 max-w-3xl rounded-2xl bg-teal-50/70 px-4 py-3 text-sm leading-6 text-teal-950">
              <span className="font-semibold">For example: </span>
              {section.example}
            </p>
          </div>
          <Image
            src={section.image.src}
            alt={section.image.alt}
            width={section.image.width}
            height={section.image.height}
            sizes="(min-width: 1024px) 1024px, 100vw"
            className="h-auto w-full border-t border-teal-100"
          />
        </section>
      ))}

      <Link href="/about" className="text-sm font-medium text-teal-700 underline underline-offset-4 hover:text-teal-900">
        See everything Mate-E does
      </Link>

      <FaqSection id="home-faq" title="Frequently asked questions" items={HOME_FAQ} />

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
