import Image from "next/image";
import Link from "next/link";
import HomeClerkAuthControls from "@/components/HomeClerkAuthControls";
import { LegalLinks } from "@/components/LegalPage";

const FEATURES = [
  { title: "Plans from a single sentence", body: "Name what you need to get done and Mate-E breaks it into steps you can start today, with honest time estimates." },
  { title: "Time on your calendar", body: "Mate-E books work blocks in the free gaps of your calendar, around your meetings and always before your deadline." },
  { title: "A daily briefing", body: "Each morning: what matters today, what's due, and when you'll do it. On screen or by email." },
  { title: "Follow-ups that don't slip", body: "Waiting on someone? Mate-E tracks it, reminds you when it's time to nudge, and drafts the message." },
  { title: "Remembers your projects", body: "Decisions, preferences and context carry over, so you never re-explain. You can see and edit everything it remembers." },
  { title: "You stay in control", body: "Every change the assistant makes can be reviewed and undone. Export or delete your data any time." },
];

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const resolvedSearchParams = await searchParams;
  const nextTarget = normalizeNextTarget(resolvedSearchParams.next);
  const hasClerk = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

  return (
    <main className="flex min-h-[calc(100vh-64px)] flex-col items-center justify-center gap-10 bg-[radial-gradient(circle_at_top,rgba(45,212,191,0.12),transparent_42%),linear-gradient(180deg,#f7fffd_0%,#ffffff_100%)] px-6 py-10">
      <section className="mx-auto flex w-full max-w-3xl flex-col items-center gap-5 rounded-[2.5rem] border border-teal-100 bg-white/88 p-8 text-center shadow-[0_24px_80px_rgba(15,118,110,0.10)] backdrop-blur sm:p-12">
        <Image
          src="/logo.png"
          alt="Mate-E logo"
          width={176}
          height={176}
          className="h-32 w-32 sm:h-44 sm:w-44"
          priority
        />
        <p className="text-sm font-medium tracking-[0.08em] text-slate-500">Ahoy, I&rsquo;m Mate-E</p>
        <div className="space-y-3">
          <h1 className="text-4xl font-semibold tracking-tight text-teal-950 sm:text-6xl">
            I help you move things forward.
          </h1>
          <p className="mx-auto max-w-2xl text-base leading-7 text-slate-700 sm:text-lg">
            Start with the thing you need to do. Mate-E helps you get it done.
          </p>
        </div>

        <Link
          href={hasClerk ? nextTarget : "/do"}
          className="block w-full max-w-2xl rounded-[1.6rem] border border-teal-200 bg-white px-5 py-4 text-left text-lg text-teal-950 shadow-sm transition hover:border-teal-300 hover:bg-teal-50"
        >
          I have a thing. Help me move it forward...
        </Link>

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
      </section>

      <section aria-labelledby="what-mate-e-does" className="mx-auto w-full max-w-5xl">
        <h2 id="what-mate-e-does" className="text-center text-2xl font-semibold tracking-tight text-teal-950">What Mate-E does</h2>
        <p className="mx-auto mt-2 max-w-2xl text-center text-sm leading-6 text-slate-600">
          Mate-E is a personal assistant for getting work done: it turns goals into plans, finds time for them, and keeps you on track.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <div key={feature.title} className="rounded-2xl border border-teal-100 bg-white/90 p-5 shadow-sm">
              <h3 className="font-semibold text-slate-950">{feature.title}</h3>
              <p className="mt-1.5 text-sm leading-6 text-slate-600">{feature.body}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 rounded-2xl border border-slate-200 bg-white/90 p-5 text-sm leading-6 text-slate-600 shadow-sm">
          <h3 className="font-semibold text-slate-950">Google Calendar (optional)</h3>
          <p className="mt-1.5">
            You can connect Google Calendar so Mate-E can see when you&rsquo;re busy. Access is read-only: Mate-E uses your events to show
            your schedule, find free time and avoid conflicts. It doesn&rsquo;t sell this data or use it for ads. See our{" "}
            <Link href="/privacy" className="font-medium text-teal-700 underline underline-offset-4">Privacy Policy</Link> for details.
          </p>
        </div>
      </section>

      <footer className="w-full pb-2">
        <LegalLinks />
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
