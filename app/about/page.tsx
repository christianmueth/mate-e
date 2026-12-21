import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import FaqSection, { type FaqItem } from "@/components/FaqSection";
import HomeClerkAuthControls from "@/components/HomeClerkAuthControls";
import { LegalLinks } from "@/components/LegalPage";
import { ABOUT_DESCRIPTION, ABOUT_TITLE, PREMIUM_PRICE_USD } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: ABOUT_TITLE },
  description: ABOUT_DESCRIPTION,
  alternates: { canonical: "/about" },
  openGraph: { title: ABOUT_TITLE, description: ABOUT_DESCRIPTION, url: "/about" },
};

const FEATURES = [
  {
    title: "AI project planning and scheduling",
    body: "Add goals in plain words and Mate-E turns them into a plan, booking focused work in the free gaps of your calendar around meetings and before deadlines. It flags conflicts, moves what you missed, tracks your progress and habit streaks, and sends a short morning briefing.",
  },
  {
    title: "Email that sounds like you",
    body: "Say what you want to get across and Mate-E writes a specific email in your voice, looking things up online when it helps, signed with your name. Pick who it's to from your contacts as you type, change anything and redraft, then send from your Gmail, schedule it or save it to drafts.",
  },
  {
    title: "Client follow-up software",
    body: "Keep track of everyone you're waiting on, from any goal or the Email tab. Mate-E checks Gmail for their reply and tells you in the app, summarizes the thread, and drafts a nudge or a full reply from your points when it's your turn.",
  },
  {
    title: "Capture briefings and drafts",
    body: "Turn notes, PDFs, slides, links and videos into capture briefings you can edit and export. Sketch or paste images on the capture board, and have Mate-E draft proposals, emails, checklists and slide presentations.",
  },
  {
    title: "Research and AI workflow automation",
    body: "Ask Mate-E to research a question on the web, with sources cited. Like a personal AI agent, it takes longer work as a background job or runs recurring instructions on a schedule; it lets you know when the result is ready, and you close it when you're done.",
  },
  {
    title: "AI project management you control",
    body: "Each project keeps its own goals, notes and files, and Mate-E remembers its context so you never re-explain. Every change can be reviewed and undone, and you can export or delete your data at any time.",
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
    <main className="bg-[radial-gradient(circle_at_top,rgba(45,212,191,0.12),transparent_42%),linear-gradient(180deg,#f7fffd_0%,#ffffff_100%)] px-4 py-10 sm:px-6 sm:py-14">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 sm:gap-14">
        <section className="mx-auto flex w-full max-w-3xl flex-col items-center gap-5 rounded-[2.5rem] border border-teal-100 bg-white/90 p-7 text-center shadow-[0_24px_80px_rgba(15,118,110,0.10)] sm:p-12">
          <Image src="/logo.png" alt="Mate-E logo" width={160} height={160} className="h-28 w-28 sm:h-40 sm:w-40" priority />
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal-700">Mate-E</p>
          <h1 className="text-3xl font-semibold tracking-tight text-teal-950 sm:text-5xl">AI productivity software for consultants and small businesses</h1>
          <p className="max-w-2xl text-base leading-7 text-slate-700 sm:text-lg">
            Mate-E is a personal AI assistant for work. It turns what you need to get done into a clear
            plan, finds time for it on your calendar, writes and tracks your email, and helps you follow through, from the first step
            to the finished work.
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

        <section aria-labelledby="who-we-serve" className="mx-auto w-full max-w-3xl text-center">
          <h2 id="who-we-serve" className="text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">Who we serve</h2>
          <p className="mt-3 text-base leading-7 text-slate-700">
            Mate-E is built for independent consultants, freelancers and small professional-services firms who juggle many clients,
            documents and deadlines. Instead of juggling separate AI productivity tools, consultants get task management, AI
            project management and client follow-up software in one workspace: Mate-E keeps track of who you&rsquo;re waiting on,
            turns client materials into briefings and slides, and blocks time on your calendar so the work actually gets done.
          </p>
          <p className="mt-3 text-base leading-7 text-slate-700">
            Freelancers get simple task management that plans the week around client deadlines. Small businesses get AI project
            management without a heavy setup, plus AI workflow automation that runs research in the background and recurring
            instructions on a schedule. Optional Gmail and Google Calendar integration keeps your email and schedule in step
            with your plans.
          </p>
        </section>

        <section aria-labelledby="features">
          <h2 id="features" className="text-center text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">What you can do with Mate-E</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <div key={feature.title} className="rounded-2xl border border-teal-100 bg-white/90 p-5 shadow-sm">
                <h3 className="font-semibold text-slate-950">{feature.title}</h3>
                <p className="mt-1.5 text-sm leading-6 text-slate-600">{feature.body}</p>
              </div>
            ))}
          </div>
          <figure className="mt-6 overflow-hidden rounded-[2rem] border border-teal-100 bg-white shadow-sm">
            <Image
              src="/screenshots/ai-capture-briefing.png"
              alt="A Mate-E capture briefing on how to write good emails, with an executive summary, key decisions and action items, and an Edit with Mate-E panel offering Tighten it up, Fix grammar and clarity and Turn it into bullet points"
              width={1900}
              height={1016}
              sizes="(min-width: 1024px) 1024px, 100vw"
              className="h-auto w-full"
            />
            <figcaption className="border-t border-teal-100 px-5 py-3 text-sm text-slate-600">
              A capture briefing: Mate-E turns notes, links and documents into an editable summary with decisions and action items.
            </figcaption>
          </figure>
        </section>

        <FaqSection id="about-faq" title="Questions from consultants and small businesses" items={ABOUT_FAQ} className="max-w-5xl" />

        <section className="grid gap-4 md:grid-cols-2">
          <section aria-labelledby="pricing" className="rounded-[2rem] border border-teal-100 bg-white/90 p-6 shadow-sm sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Pricing</p>
            <h2 id="pricing" className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">Free to start; Premium is ${PREMIUM_PRICE_USD} per month</h2>
            <p className="mt-3 text-sm leading-7 text-slate-700 sm:text-base">
              Our goal is to make powerful AI productivity tools affordable and accessible to everyone.
            </p>
            <Link href="/billing" className="mt-4 inline-block text-sm font-medium text-teal-700 underline underline-offset-4 hover:text-teal-900">
              See plans
            </Link>
          </section>
          <section aria-labelledby="founder" className="rounded-[2rem] border border-teal-100 bg-white/90 p-6 shadow-sm sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Meet the founder</p>
            <h2 id="founder" className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">Christian Mueth</h2>
            <p className="mt-3 text-sm leading-7 text-slate-700 sm:text-base">
              Christian is the founder of Muon Mechatronics, a Virginia Tech engineering graduate, and a former JPMorgan Chase
              software engineer. He created Mate-E to help people spend less time managing work and more time accomplishing
              meaningful goals.
            </p>
          </section>
        </section>

        <section aria-labelledby="google-calendar" className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Optional integration</p>
          <h2 id="google-calendar" className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">Google Calendar</h2>
          <p className="mt-3 text-sm leading-7 text-slate-700 sm:text-base">
            You can connect your Google Calendar so Mate-E and Google show the same schedule. Connecting is optional: Mate-E works
            without it. If you connect, Mate-E asks to <strong>see your calendars and view and edit their events</strong>, and uses
            that access only to:
          </p>
          <ul className="mt-3 list-disc space-y-1.5 pl-6 text-sm leading-7 text-slate-700 sm:text-base">
            {CALENDAR_USES.map((use) => <li key={use}>{use}</li>)}
          </ul>
          <p className="mt-3 text-sm leading-7 text-slate-700 sm:text-base">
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
        </section>

        <section aria-labelledby="gmail" className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Optional integration</p>
          <h2 id="gmail" className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">Gmail</h2>
          <p className="mt-3 text-sm leading-7 text-slate-700 sm:text-base">
            You can connect Gmail so Mate-E keeps track of the people you&rsquo;re waiting on. Connecting is optional. If you connect,
            Mate-E asks to <strong>read your email, create drafts and send email</strong>, and uses that access only for the follow-ups you set up and the emails it drafts for you, to:
          </p>
          <ul className="mt-3 list-disc space-y-1.5 pl-6 text-sm leading-7 text-slate-700 sm:text-base">
            {GMAIL_USES.map((use) => <li key={use}>{use}</li>)}
          </ul>
          <p className="mt-3 text-sm leading-7 text-slate-700 sm:text-base">
            Mate-E only looks for messages with the people and threads in your follow-ups (and your recent sent email, if you turn on
            suggestions); for contact suggestions it reads just the sender and recipient names and addresses of recent email. It sends only emails you reviewed and chose to send, it
            never deletes or labels email, and it does not store the content of your email. It never sells your data, never uses it for advertising, and does not use it to train AI
            models. You can disconnect at any time. Mate-E&rsquo;s use of information received from Google APIs adheres to the{" "}
            <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" className="font-medium text-teal-700 underline underline-offset-4">
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements.
          </p>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <Link href="/privacy" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-200 hover:bg-teal-50/40">
            <h2 className="font-semibold text-slate-950">Privacy Policy</h2>
            <p className="mt-1.5 text-sm leading-6 text-slate-600">What we collect, how we use it, and how to export or delete your data.</p>
          </Link>
          <Link href="/terms" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-200 hover:bg-teal-50/40">
            <h2 className="font-semibold text-slate-950">Terms of Service</h2>
            <p className="mt-1.5 text-sm leading-6 text-slate-600">The terms for using Mate-E, including plans and billing.</p>
          </Link>
        </section>

        <section className="flex flex-col items-center gap-4 rounded-[2rem] border border-teal-100 bg-white/90 p-7 text-center shadow-sm">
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

        <footer className="pb-2">
          <LegalLinks />
          <p className="mt-2 text-center text-xs text-slate-400">© {new Date().getFullYear()} Mate-E</p>
        </footer>
      </div>
    </main>
  );
}
