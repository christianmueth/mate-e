import type { Metadata } from "next";
import Link from "next/link";
import FaqSection, { type FaqItem } from "@/components/FaqSection";
import HomeClerkAuthControls from "@/components/HomeClerkAuthControls";
import ProductCarousel from "@/components/ProductCarousel";
import { PRODUCT_SLIDES } from "@/components/productSlides";
import { LegalLinks } from "@/components/LegalPage";
import AiSurface from "@/components/AiSurface";
import AnimatedLogo from "@/components/AnimatedLogo";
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
  { title: "Consultants", body: "Task management, client follow-up and AI project management in one workspace." },
  { title: "Freelancers", body: "Simple task management that plans your week around client deadlines." },
  { title: "Small businesses", body: "AI workflow automation and project plans, without a heavy setup." },
];

/** `icon` is the path of a 24x24 outline icon. */
const FEATURES = [
  {
    title: "AI project planning and scheduling",
    body: "Turn goals into a plan, with focused work booked in the free gaps of your calendar.",
    points: ["Conflict alerts", "Missed work moved", "Morning briefing"],
    icon: "M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm4 9 2 2 4-4",
  },
  {
    title: "Email that sounds like you",
    body: "Say what you want to get across and get a draft in your voice, ready to edit.",
    points: ["Send from Gmail", "Schedule", "Save to drafts"],
    icon: "M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm-1 1.5 9 6 9-6",
  },
  {
    title: "Client follow-up software",
    body: "See everyone you\u2019re waiting on, and know when they reply.",
    points: ["Reply alerts", "Thread summaries", "Drafted nudges"],
    icon: "M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6M12 8v4l3 2",
  },
  {
    title: "Capture briefings and drafts",
    body: "Turn notes, PDFs, slides, links and videos into briefings you can edit and export.",
    points: ["Sketch board", "Proposals", "Slide decks"],
    icon: "M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm7 0v5h5M9 13h6m-6 4h6",
  },
  {
    title: "Research and AI workflow automation",
    body: "Hand off web research like you would to a personal AI agent, and hear back when it\u2019s ready.",
    points: ["Cited sources", "Background jobs", "Recurring tasks"],
    icon: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 5 5M11 8v6m-3-3h6",
  },
  {
    title: "AI project management you control",
    body: "Each project keeps its own goals, notes, files and memory, so you never re-explain.",
    points: ["Review changes", "Undo", "Export or delete data"],
    icon: "M12 3l8 3v6c0 4.5-3.3 7.8-8 9-4.7-1.2-8-4.500-8-9V6l8-3Zm-3.500 9 2.500 2.500 4.500-4.500",
  },
];

/** Different questions from the homepage FAQ: these answer comparison and fit searches. */
const ABOUT_FAQ: FaqItem[] = [
  {
    question: "What makes Mate-E different from other AI productivity tools for consultants?",
    answer:
      "Most tools cover one piece: a task list, a calendar or an email client. Mate-E connects them. A goal becomes tasks, the tasks get time on your calendar, and the emails you send for them are tracked until the client replies, so nothing falls through the gaps between apps.",
  },
  {
    question: "Is Mate-E good for task management for freelancers?",
    answer:
      "Yes. Freelancers can keep a project per client, turn each deliverable into goals and tasks, and let Mate-E book the work around deadlines. The free plan is enough to try it on a real project before deciding on Premium.",
  },
  {
    question: "How does the client follow-up software work?",
    answer:
      "Add the people you are waiting on to a goal, or write an email and ask Mate-E to remind you if they don\u2019t reply. With Gmail connected, it notices their reply, tells you what it means, and drafts the next message when it\u2019s your turn. It never sends anything you haven\u2019t reviewed.",
  },
  {
    question: "What AI workflow automation can Mate-E do?",
    answer:
      "It can run longer research as a background job and write up the results with sources, run recurring instructions on a schedule, send a morning briefing, and suggest follow-ups from your sent email if you turn that on. It lets you know when a result is ready.",
  },
  {
    question: "Can a small business use Mate-E for AI project management?",
    answer:
      "Yes. Each project keeps its own goals, notes, files and memory, and Mate-E plans the steps and schedules them. Every change can be undone, and you can export or delete your data at any time.",
  },
];

const CALENDAR_POINTS = ["Events sync both ways", "Work blocks fit around your meetings", "Today\u2019s events in your briefing"];
const GMAIL_POINTS = ["Know when someone replies", "Thread summaries and drafted replies", "Nothing sends until you approve it"];

/** The full Google data-use disclosures, shown in each integration's dropdown. */
const CALENDAR_USES = [
  "Show your Google Calendar events in Mate-E's calendar, and keep them up to date.",
  "Add the events you create in Mate-E, including work blocks from your plans, to Google Calendar.",
  "Carry changes and deletions both ways, so both calendars stay the same.",
  "Find free time and avoid conflicts when scheduling work blocks.",
  "Include today's events in your daily briefing.",
];

const GMAIL_USES = [
  "Notice when someone you're waiting on replies and work out what it means: answered, asked you for something, will answer by a date, or out of office. You confirm before a goal is marked done.",
  "Let you know in Mate-E when they reply: on your Do page, with a count in the top bar.",
  "If you turn it on, suggest follow-ups from your recent sent email that are still waiting for an answer, with the reason. You choose what to track.",
  "Summarize your email thread with that person when you ask.",
  "Use that thread to draft your nudge or reply, and save the draft to your Gmail drafts when you ask.",
  "Suggest people as you type in a \u201cTo\u201d box, from the names and addresses on your recent email (never the message text).",
  "Send a follow-up or a drafted email from your Gmail after you review it and press Send, or at a time you pick. You can cancel a scheduled email until it goes out.",
];

export default function AboutPage() {
  const hasClerk = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

  return (
    <AiSurface>
    <main className="px-4 py-10 sm:px-6 sm:py-14">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 sm:gap-14">
        <section className="mx-auto flex w-full max-w-3xl flex-col items-center gap-5 ai-card ai-ring rounded-[2.5rem] border border-teal-100 bg-white p-7 text-center shadow-[0_24px_80px_rgba(15,118,110,0.10)] sm:p-12">
          <AnimatedLogo className="w-52 sm:w-72" />
          <p className="text-lg sm:text-2xl"><RobotText typed delay={1200} text="Ahoy, I'm Mate-E" /></p>
          <h1 className="ai-title pb-1 text-3xl font-semibold tracking-tight sm:text-5xl">AI productivity software for consultants and small businesses</h1>
          <p className="max-w-2xl text-base leading-7 text-slate-700 sm:text-lg">
            Your personal AI assistant for work. Mate-E plans your tasks, finds time for them, and helps you follow through.
          </p>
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
            <h2 id="who-we-serve" className="text-center text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">Who we serve</h2>
          </Reveal>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {AUDIENCES.map((audience, index) => (
              <Reveal key={audience.title} delay={index * 120}>
                <div className="ai-card glow-card h-full rounded-2xl border border-teal-200 bg-white p-5 text-center shadow-sm">
                  <h3 className="font-semibold text-teal-950">{audience.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-slate-700">{audience.body}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        <section aria-labelledby="features">
          <Reveal>
            <h2 id="features" className="text-center text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">What you can do with Mate-E</h2>
          </Reveal>
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature, index) => (
              <Reveal key={feature.title} effect="pop" delay={(index % 3) * 120}>
                <div className="ai-card glow-card flex h-full flex-col rounded-2xl border border-teal-100 bg-white p-5 shadow-sm">
                  <span className="glow-card-icon flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">
                      <path d={feature.icon} />
                    </svg>
                  </span>
                  <h3 className="mt-4 font-semibold text-slate-950">{feature.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-slate-600">{feature.body}</p>
                  <ul className="mt-auto flex flex-wrap gap-1.5 pt-4">
                    {feature.points.map((point) => (
                      <li key={point} className="rounded-full bg-teal-100/70 px-2.5 py-1 text-xs font-medium text-teal-900">{point}</li>
                    ))}
                  </ul>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        <Reveal>
          <ProductCarousel slides={PRODUCT_SLIDES} label="A closer look at Mate-E" />
        </Reveal>

        <Reveal>
          <FaqSection id="about-faq" title="Questions from consultants and small businesses" items={ABOUT_FAQ} className="max-w-5xl" />
        </Reveal>

        <Reveal className="grid gap-4 md:grid-cols-2">
          <section aria-labelledby="pricing" className="ai-card glow-card h-full rounded-[2rem] border border-teal-100 bg-white p-6 shadow-sm sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Pricing</p>
            <h2 id="pricing" className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">Free to start; Premium is ${PREMIUM_PRICE_USD} per month</h2>
            <p className="mt-3 text-sm leading-7 text-slate-700 sm:text-base">
              Powerful AI productivity tools, affordable for everyone.
            </p>
            <Link href="/billing" className="mt-4 inline-block text-sm font-medium text-teal-700 underline underline-offset-4 hover:text-teal-900">
              See plans
            </Link>
          </section>
          <section aria-labelledby="founder" className="ai-card glow-card h-full rounded-[2rem] border border-teal-100 bg-white p-6 shadow-sm sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Meet the founder</p>
            <h2 id="founder" className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">Christian Mueth</h2>
            <p className="mt-3 text-sm leading-7 text-slate-700 sm:text-base">
              Founder of Muon Mechatronics, Virginia Tech engineering graduate and former JPMorgan Chase software engineer.
              Christian built Mate-E so people spend less time managing work and more time on goals that matter.
            </p>
          </section>
        </Reveal>

        <section aria-labelledby="integrations">
          <Reveal className="text-center">
            <h2 id="integrations" className="text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">Optional integrations</h2>
            <p className="mt-2 text-sm leading-6 text-slate-700 sm:text-base">
              Mate-E works without them. Your data is never sold, used for ads or used to train AI models, and you can disconnect any time.
            </p>
          </Reveal>
          <div className="mt-6 grid items-start gap-4 md:grid-cols-2">
            <Reveal effect="pop">
              <section aria-labelledby="google-calendar" className="ai-card rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
                <h3 id="google-calendar" className="text-xl font-semibold tracking-tight text-slate-950">Google Calendar</h3>
                <p className="mt-2 text-sm leading-6 text-slate-700">One schedule in both places.</p>
                <ul className="mt-3 space-y-1.5 text-sm leading-6 text-slate-700">
                  {CALENDAR_POINTS.map((point) => (
                    <li key={point} className="flex gap-2"><span aria-hidden="true" className="font-semibold text-teal-600">✓</span>{point}</li>
                  ))}
                </ul>
                <details className="group mt-4 border-t border-slate-100">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg pt-4 text-sm font-medium text-teal-700 hover:text-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 [&::-webkit-details-marker]:hidden">
                    How your Google Calendar data is used
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none">
                      <path d="m5 7.5 5 5 5-5" />
                    </svg>
                  </summary>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  You can connect your Google Calendar so Mate-E and Google show the same schedule. Connecting is optional: Mate-E works
                  without it. If you connect, Mate-E asks to <strong>see your calendars and view and edit their events</strong>, and uses
                  that access only to:
                </p>
                <ul className="mt-3 list-disc space-y-1.5 pl-6 text-sm leading-6 text-slate-600">
                  {CALENDAR_USES.map((use) => <li key={use}>{use}</li>)}
                </ul>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  Mate-E only writes to Google Calendar to reflect what you do in Mate-E, and you can turn off either direction. It never sells
                  your calendar data, never uses it for advertising, and does not use it to train AI models. You can disconnect at any time,
                  and Mate-E then deletes the copies of your Google events it stored. Mate-E&rsquo;s use of information
                  received from Google APIs adheres to the{" "}
                  <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" className="font-medium text-teal-700 underline underline-offset-4">
                    Google API Services User Data Policy
                  </a>
                  , including the Limited Use requirements. Details are in our{" "}
                  <Link href="/privacy" className="font-medium text-teal-700 underline underline-offset-4">Privacy Policy</Link>.
                </p>
                </details>
              </section>
            </Reveal>
            <Reveal effect="pop" delay={120}>
              <section aria-labelledby="gmail" className="ai-card rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
                <h3 id="gmail" className="text-xl font-semibold tracking-tight text-slate-950">Gmail</h3>
                <p className="mt-2 text-sm leading-6 text-slate-700">Keep track of who you’re waiting on.</p>
                <ul className="mt-3 space-y-1.5 text-sm leading-6 text-slate-700">
                  {GMAIL_POINTS.map((point) => (
                    <li key={point} className="flex gap-2"><span aria-hidden="true" className="font-semibold text-teal-600">✓</span>{point}</li>
                  ))}
                </ul>
                <details className="group mt-4 border-t border-slate-100">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg pt-4 text-sm font-medium text-teal-700 hover:text-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 [&::-webkit-details-marker]:hidden">
                    How your Gmail data is used
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none">
                      <path d="m5 7.5 5 5 5-5" />
                    </svg>
                  </summary>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  You can connect Gmail so Mate-E keeps track of the people you&rsquo;re waiting on. Connecting is optional. If you connect,
                  Mate-E asks to <strong>read your email, create drafts and send email</strong>, and uses that access only for the follow-ups you set up and the emails it drafts for you, to:
                </p>
                <ul className="mt-3 list-disc space-y-1.5 pl-6 text-sm leading-6 text-slate-600">
                  {GMAIL_USES.map((use) => <li key={use}>{use}</li>)}
                </ul>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  Mate-E only looks for messages with the people and threads in your follow-ups (and your recent sent email, if you turn on
                  suggestions); for contact suggestions it reads just the sender and recipient names and addresses of recent email. It sends only emails you reviewed and chose to send, it
                  never deletes or labels email, and it does not store the content of your email. It never sells your data, never uses it for advertising, and does not use it to train AI
                  models. You can disconnect at any time. Mate-E&rsquo;s use of information received from Google APIs adheres to the{" "}
                  <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" className="font-medium text-teal-700 underline underline-offset-4">
                    Google API Services User Data Policy
                  </a>
                  , including the Limited Use requirements.
                </p>
                </details>
              </section>
            </Reveal>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <Link href="/privacy" className="ai-card glow-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-slate-950">Privacy Policy</h2>
            <p className="mt-1.5 text-sm leading-6 text-slate-600">What we collect, how we use it, and how to export or delete your data.</p>
          </Link>
          <Link href="/terms" className="ai-card glow-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-slate-950">Terms of Service</h2>
            <p className="mt-1.5 text-sm leading-6 text-slate-600">The terms for using Mate-E, including plans and billing.</p>
          </Link>
        </section>

        <Reveal>
        <section className="flex flex-col items-center ai-card ai-ring gap-4 rounded-[2rem] border border-teal-100 bg-white p-7 text-center shadow-sm">
          <h2 className="text-xl font-semibold text-teal-950 sm:text-2xl">Ready to move things forward?</h2>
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
