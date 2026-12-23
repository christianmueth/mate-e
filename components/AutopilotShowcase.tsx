import Reveal from "@/components/Reveal";

const POINTS = [
  {
    title: "Rescues stuck projects",
    text: "When a client hasn't sent what you need, it writes the follow-up, finds work that can go ahead, and tells you what the wait does to your deadline.",
  },
  {
    title: "Reacts as things happen",
    text: "A reply, a missed session or a changed deadline starts a fresh check within minutes, not just once a day.",
  },
  {
    title: "One inbox for every decision",
    text: "Drafts and fixes wait for your OK in one place. Every change to your calendar comes with an Undo.",
  },
];

const RECOVERY_STEPS = [
  { title: "Spots the missing reply", text: "A follow-up past its date, or a client still silent days before the deadline." },
  { title: "Writes the follow-up", text: "In the background, ready for you to read, change and send." },
  { title: "Keeps other work moving", text: "Steps that don't need the reply get the time you already booked, or new time." },
  { title: "Moves what needs the reply", text: "Sessions that can't happen yet move to after the reply is expected." },
  { title: "Warns about the deadline", text: "In one plain sentence, with a later date to agree if the reply would come too late." },
  { title: "Resumes when they reply", text: "When the answer arrives (Gmail spots it, or you mark it), the plan closes and time to finish is booked." },
];

/** A static picture of a recovery plan in the inbox, so visitors see what it looks like. */
function RecoveryMock() {
  return (
    <div aria-hidden="true" className="rounded-[1.5rem] border border-slate-200 bg-white p-4 text-left shadow-[0_18px_50px_rgba(15,118,110,0.12)] sm:p-5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Inbox</p>
      <div className="mt-2 rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">Deadline is tight</span>
          <span className="text-[10px] font-medium text-slate-600">Autopilot is rescuing this</span>
        </div>
        <p className="mt-1.5 text-sm font-semibold text-slate-950">Deliver the Wrenfield report</p>
        <p className="mt-0.5 text-xs leading-5 text-slate-700">It&rsquo;s due Fri. If Dana replies by Thu, that leaves one working day to finish.</p>
        <p className="mt-2 flex gap-2 text-xs text-slate-700"><span className="text-emerald-600">✓</span>Thu 9:00 to 11:00 now goes to &ldquo;Draft the outline&rdquo;</p>
        <div className="mt-2.5 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[10px] text-slate-500">Follow-up to Dana, written and ready</p>
          <p className="mt-1 text-xs font-semibold text-slate-900">Figures for the Wrenfield report</p>
          <p className="mt-0.5 text-xs leading-5 text-slate-600">Could you send the Q3 figures by Thursday? I need them to finish the report.</p>
          <div className="mt-2 flex gap-1.5">
            <span className="rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-2.5 py-0.5 text-[11px] font-medium text-white">Send</span>
            <span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">Edit</span>
          </div>
        </div>
        <p className="mt-2 text-[10px] text-slate-500">When Dana replies, Autopilot picks this back up on its own.</p>
      </div>
    </div>
  );
}

/**
 * Autopilot on the marketing pages: "compact" (homepage) is the three main points beside a picture
 * of a recovery plan; "full" (About) also walks through automatic project recovery step by step.
 */
export default function AutopilotShowcase({ variant }: { variant: "compact" | "full" }) {
  const full = variant === "full";
  return (
    <section id="autopilot" aria-labelledby="autopilot-showcase" className="ai-card mx-auto w-full max-w-5xl scroll-mt-24 rounded-[2rem] border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-cyan-50 p-6 shadow-sm sm:p-10">
      <Reveal>
        <p className="flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-800">
          <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
          Autopilot
        </p>
        <h2 id="autopilot-showcase" className="mt-2 text-balance text-center text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">
          {full ? "Automatic project recovery, without opening Mate-E" : "Keeps your projects moving while you're away"}
        </h2>
        <p className="mx-auto mt-2 max-w-2xl text-balance text-center text-sm leading-6 text-slate-600 sm:text-base">
          {full
            ? "Your deliverable is due Friday and the client still hasn't sent what you need. Autopilot notices, works around it and gets it back on track, within the permissions you set."
            : "Mate-E checks every goal, finds what's holding it back, and fixes it or asks you first. You decide what it may do on its own."}
        </p>
      </Reveal>

      <div className="mt-8 grid items-center gap-8 lg:grid-cols-[1fr_1.05fr]">
        <Reveal>
          {full ? (
            <ol className="grid gap-3 sm:grid-cols-2">
              {RECOVERY_STEPS.map((step, index) => (
                <li key={step.title} className="rounded-2xl border border-emerald-100 bg-white/90 p-4">
                  <p className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-xs font-semibold text-white">{index + 1}</span>
                    {step.title}
                  </p>
                  <p className="mt-1.5 text-xs leading-5 text-slate-600">{step.text}</p>
                </li>
              ))}
            </ol>
          ) : (
            <ul className="space-y-4">
              {POINTS.map((point) => (
                <li key={point.title} className="flex gap-3">
                  <span aria-hidden="true" className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-xs text-white">✓</span>
                  <span>
                    <span className="block text-base font-semibold text-slate-950">{point.title}</span>
                    <span className="mt-0.5 block text-sm leading-6 text-slate-600">{point.text}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Reveal>
        <Reveal effect="pop">
          <RecoveryMock />
        </Reveal>
      </div>

      {full ? (
        <Reveal>
          <p className="mx-auto mt-8 max-w-3xl text-balance rounded-2xl bg-emerald-100/50 px-5 py-4 text-center text-sm leading-6 text-emerald-950">
            <strong>You set the rules.</strong> Choose whether Autopilot may move sessions, book time, change target dates or send follow-ups on its own. Anything you haven&rsquo;t allowed waits in your inbox, and every calendar change can be undone.
          </p>
        </Reveal>
      ) : null}
    </section>
  );
}
