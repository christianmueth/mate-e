import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import AuthResync from "@/components/AuthResync";
import FreeTaskListGenerator from "@/components/FreeTaskListGenerator";
import HomeClerkAuthControls from "@/components/HomeClerkAuthControls";
import { LegalLinks } from "@/components/LegalPage";
import { HOME_DESCRIPTION, HOME_TITLE, PREMIUM_PRICE_USD, SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: HOME_TITLE, description: HOME_DESCRIPTION, url: "/" },
};

const PLANNING_FEATURES = [
  {
    title: "AI Project Planning & Scheduling",
    body: "Name a goal and Mate-E breaks it into a project plan, then books each step in the free gaps of your calendar, synced with Google Calendar.",
  },
  {
    title: "AI Task Management",
    body: "Projects keep their own goals, tasks and notes. The assistant adds, moves and prioritizes tasks, and a morning briefing plans your day.",
  },
  {
    title: "Automated Client Follow-up Tracking",
    body: "Track who you're waiting on. Mate-E watches Gmail for their reply, tells you when it arrives, and drafts the nudge when it's your turn.",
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
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#app`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      description: HOME_DESCRIPTION,
      applicationCategory: "BusinessApplication",
      applicationSubCategory: "AI task manager",
      operatingSystem: "Web",
      image: `${SITE_URL}/icon-512.png`,
      offers: [
        { "@type": "Offer", name: "Free", price: "0", priceCurrency: "USD" },
        {
          "@type": "Offer",
          name: "Premium",
          price: PREMIUM_PRICE_USD,
          priceCurrency: "USD",
          priceSpecification: { "@type": "UnitPriceSpecification", price: PREMIUM_PRICE_USD, priceCurrency: "USD", unitCode: "MON" },
        },
      ],
      publisher: { "@type": "Organization", name: SITE_NAME, url: `${SITE_URL}/`, logo: `${SITE_URL}/icon-512.png` },
    },
  ],
};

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
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700">Mate-E · Your AI productivity workspace</p>
          <h1 className="text-3xl font-semibold tracking-tight text-teal-950 sm:text-5xl">Free AI Task List Generator</h1>
          <p className="mx-auto max-w-2xl text-base leading-7 text-slate-700 sm:text-lg">
            Generate a plan, then bring it to life with Mate-E&rsquo;s AI-powered project management, calendar scheduling and email
            follow-ups.
          </p>
        </div>

        {hasClerk ? <AuthResync nextTarget={bouncedFrom} /> : null}

        <FreeTaskListGenerator
          signUpHref={hasClerk ? "/sign-up" : "/do"}
          example={
            <section aria-labelledby="example-plan" className="mt-6 rounded-[1.6rem] border border-slate-200 bg-slate-50/70 p-5 sm:p-6">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">Example goal</p>
              <p className="mt-1 font-medium text-slate-900">{EXAMPLE_PLAN.goal}</p>
              <h2 id="example-plan" className="mt-4 text-base font-semibold text-teal-950">Your AI-generated action plan</h2>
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

        <p className="text-sm text-slate-600">AI task management for consultants and small businesses. Free to start, full access for $3/month.</p>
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

      <section aria-labelledby="planning-and-follow-ups" className="mx-auto w-full max-w-3xl text-center">
        <h2 id="planning-and-follow-ups" className="text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">
          AI Project Planning and Client Follow-ups
        </h2>
        <div className="mt-6 grid gap-4 text-left sm:grid-cols-3">
          {PLANNING_FEATURES.map((feature) => (
            <div key={feature.title} className="rounded-2xl border border-teal-100 bg-white/90 p-5 shadow-sm">
              <h3 className="font-semibold text-slate-950">{feature.title}</h3>
              <p className="mt-1.5 text-sm leading-6 text-slate-600">{feature.body}</p>
            </div>
          ))}
        </div>
        <Link href="/about" className="mt-5 inline-block text-sm font-medium text-teal-700 underline underline-offset-4 hover:text-teal-900">
          See everything Mate-E does
        </Link>
      </section>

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
