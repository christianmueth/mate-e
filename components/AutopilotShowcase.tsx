import { LoopingDemo } from "@/components/Demo";
import Reveal from "@/components/Reveal";

const POINTS = [
  {
    title: "Rescues stuck projects",
    text: "When a client hasn't sent what you need, it writes the follow-up, finds work that can go ahead, and tells you what the wait does to your deadline.",
  },
  {
    title: "Writes for you while you're away",
    text: "A reply when someone writes back, an email to the person in your project memory who can help, and briefs, researched documents and presentations for goals that need them.",
  },
  {
    title: "Reacts as things happen",
    text: "A reply, a missed session or a changed deadline starts a fresh check within minutes, not just once a day.",
  },
  {
    title: "You stay in control",
    text: "Emails wait for your OK in one inbox unless you allow it to send them itself, and \u201cWhile you were away\u201d shows everything it did, with an Undo for every calendar change.",
  },
];

const WRITING = [
  { title: "Replies", text: "When someone you're waiting on writes back, it reads the thread and writes your reply from what the project knows." },
  { title: "What their email asks for", text: "If the email asks for a proposal, a brief or slides, it starts writing that too." },
  { title: "The right person", text: "When a goal stalls, it looks through your project memory for someone who could help, and writes them an email." },
  { title: "Work done for you on your schedule", text: "It does the work itself where it can: compiles a list (like the materials for a prototype), researches options and prices with sources, or writes a plan, brief, proposal or presentation. Once a week or with each daily check." },
];

const RECOVERY_STEPS = [
  { title: "Spots the missing reply", text: "A follow-up past its date, or a client still silent days before the deadline." },
  { title: "Writes the follow-up", text: "In the background, ready for you to read, change and send." },
  { title: "Keeps other work moving", text: "Steps that don't need the reply get the time you already booked, or new time." },
  { title: "Moves what needs the reply", text: "Sessions that can't happen yet move to after the reply is expected." },
  { title: "Warns about the deadline", text: "In one plain sentence, with a later date to agree if the reply would come too late." },
  { title: "Resumes when they reply", text: "When the answer arrives (Gmail spots it, or you mark it), the plan closes and time to finish is booked." },
];

/**
 * Autopilot on the marketing pages: "compact" (homepage) is the main points beside a recording of
 * Autopilot in the real app (a check, then "While you were away"); "full" (About) also walks through automatic project
 * recovery step by step and what Autopilot writes for you.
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
            : "Mate-E checks every goal, finds what's holding it back, fixes it or asks you first, and writes the replies, emails and documents that move it forward. You decide what it may do on its own."}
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
          <LoopingDemo
            clip="autopilot"
            label="Recording of Autopilot on the Mate-E Do page: pressing Check now updates three goals, then While you were away lists a session it moved (with Undo), a follow-up email waiting for your OK, and a materials list it is compiling"
          />
        </Reveal>
      </div>

      {full ? (
        <div className="mt-10">
          <Reveal>
            <h3 className="text-balance text-center text-xl font-semibold tracking-tight text-teal-950 sm:text-2xl">It writes for you while you&rsquo;re away</h3>
            <p className="mx-auto mt-2 max-w-2xl text-balance text-center text-sm leading-6 text-slate-600">
              When you come back, &ldquo;While you were away&rdquo; on your Do page shows everything it did and wrote.
            </p>
          </Reveal>
          <Reveal>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {WRITING.map((item) => (
                <li key={item.title} className="rounded-2xl border border-emerald-100 bg-white/90 p-4">
                  <p className="text-sm font-semibold text-slate-950">{item.title}</p>
                  <p className="mt-1.5 text-xs leading-5 text-slate-600">{item.text}</p>
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      ) : null}

      {full ? (
        <Reveal>
          <p className="mx-auto mt-8 max-w-3xl text-balance rounded-2xl bg-emerald-100/50 px-5 py-4 text-center text-sm leading-6 text-emerald-950">
            <strong>You set the rules.</strong> Choose whether Autopilot may move sessions, book time or change target dates on its own, whether it may send the follow-ups, replies and emails it writes, and turn each kind of writing on or off. Sending is off until you allow it, so every email waits for you to press Send; anything you haven&rsquo;t allowed waits in your inbox, and every calendar change can be undone.
          </p>
        </Reveal>
      ) : null}
    </section>
  );
}
