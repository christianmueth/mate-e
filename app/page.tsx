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
    title: "AI project planning",
    body: "Name a goal and Mate-E breaks it into steps, then books each one in the free gaps of your calendar.",
  },
  {
    title: "Task management",
    body: "Projects keep their own goals, tasks and notes, and the assistant can add, move and prioritize tasks for you.",
  },
  {
    title: "Client follow-ups",
    body: "Track who you're waiting on. Mate-E watches Gmail for replies and drafts the nudge when it's your turn.",
  },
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
          width={176}
          height={176}
          className="h-32 w-32 sm:h-44 sm:w-44"
          priority
        />
        <p className="text-sm font-medium tracking-[0.08em] text-slate-500">Ahoy, I&rsquo;m Mate-E. I help you move things forward.</p>
        <div className="space-y-3">
          <h1 className="text-3xl font-semibold tracking-tight text-teal-950 sm:text-5xl">
            AI Task Manager for Consultants and Small Businesses
          </h1>
          <p className="mx-auto max-w-2xl text-base leading-7 text-slate-700 sm:text-lg">
            Turn goals into actionable tasks, organize projects, and track client follow-ups. Free to start, full access for $3/month.
          </p>
        </div>

        {hasClerk ? <AuthResync nextTarget={bouncedFrom} /> : null}

        {/* A full page load (not client navigation) lets Clerk refresh a stale session on the way in. */}
        <a
          href={hasClerk ? nextTarget : "/do"}
          className="block w-full max-w-2xl rounded-[1.6rem] border border-teal-200 bg-white px-5 py-4 text-left text-lg text-teal-950 shadow-sm transition hover:border-teal-300 hover:bg-teal-50"
        >
          I have a thing. Help me move it forward...
        </a>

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
          What is Mate-E? Learn more →
        </Link>
      </section>

      <section
        aria-labelledby="free-task-list-generator"
        className="mx-auto flex w-full max-w-3xl flex-col items-center gap-5 rounded-[2.5rem] border border-teal-100 bg-white/88 p-8 text-center shadow-[0_24px_80px_rgba(15,118,110,0.10)] backdrop-blur sm:p-12"
      >
        <div className="space-y-2">
          <h2 id="free-task-list-generator" className="text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">
            Free AI Task List Generator
          </h2>
          <p className="text-base leading-7 text-slate-700">Turn any goal into an actionable plan.</p>
        </div>
        <FreeTaskListGenerator signUpHref={hasClerk ? "/sign-up" : "/do"} />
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
