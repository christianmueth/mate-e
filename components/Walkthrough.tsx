import type { ReactNode } from "react";
import type { WorkflowPhase } from "@/components/WorkflowCarousel";
import { AgentPlanPreview, BrowserFrame, DocumentPreview, GoalChatPreview, PresentationPreview, SendEmailPreview, StepPlanPreview, WeekPreview } from "@/components/ProductPreviews";
import Reveal from "@/components/Reveal";

type Step = { id: string; name: string; title: string; text: string; preview: ReactNode };
/** One of the app's three pages. `icon` is the path of a 24x24 outline icon, the same one the app's tabs use. */
type Phase = { id: string; name: string; purpose: string; icon: string; steps: Step[] };

/** One sample job, a proposal for Wrenfield Interiors, taken through Do, then Plan, then Capture. */
const PHASES: Phase[] = [
  {
    id: "do",
    name: "Do",
    purpose: "Say what you need",
    icon: "M13 3 5 13h6l-1 8 8-10h-6l1-8Z",
    steps: [
      { id: "goal", name: "Set the goal", title: "Turn an email into a goal", text: "Dana at Wrenfield writes back asking for a proposal by Thursday. Mate-E spots her reply in Gmail. Tell your AI assistant to make it a goal and it adds it, with the due date.", preview: <GoalChatPreview /> },
      { id: "agent", name: "Start a background agent", title: "Let a background agent run it", text: "A background agent works from your project's context. It builds and manages the plan as goals with days, and writes the documentation, such as a brief with its sources, while you get on with your day.", preview: <AgentPlanPreview /> },
    ],
  },
  {
    id: "plan",
    name: "Plan",
    purpose: "Make time for it",
    icon: "M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z",
    steps: [
      { id: "steps", name: "Break it into steps", title: "Break it into steps", text: "Each goal gets a step-by-step plan, with a free time found for every step. Change anything before you add it.", preview: <StepPlanPreview /> },
      { id: "week", name: "See your week", title: "See it in your week", text: "The steps land on your calendar, in the gaps between your meetings. Check them off as you go and the goal moves forward.", preview: <WeekPreview /> },
    ],
  },
  {
    id: "capture",
    name: "Capture",
    purpose: "Get it finished",
    icon: "M12 4v11m0 0-4-4m4 4 4-4M5 19h14",
    steps: [
      { id: "notes", name: "Drop in notes", title: "Drop in what you have", text: "When it is time to write, add your meeting notes, PDFs, slides or photos. Messy is fine: Mate-E pulls out the decisions, dates and next steps.", preview: <CapturePreview /> },
      { id: "draft", name: "Get the draft", title: "Open a finished draft", text: "The proposal is written from your notes. Change it yourself or ask for an edit, then download it as Word or PDF.", preview: <DocumentPreview /> },
      { id: "slides", name: "Make the slides", title: "Turn it into slides", text: "The same work becomes a presentation with speaker notes. Pick a color theme and download it as PowerPoint.", preview: <PresentationPreview /> },
      { id: "send", name: "Send it by email", title: "Send it by email", text: "Mate-E writes the email to Dana from your notes. Read it, then send it now or later through Gmail. If she goes quiet, Mate-E brings it back with a nudge drafted.", preview: <SendEmailPreview /> },
    ],
  },
];

/** Every step with its number across the whole walkthrough. */
const NUMBERED = PHASES.flatMap((phase) => phase.steps).map((step, index) => ({ id: step.id, number: index + 1 }));
const numberOf = (id: string) => NUMBERED.find((step) => step.id === id)?.number ?? 0;

export const WALKTHROUGH_STEPS = NUMBERED.length;

/** The homepage carousel's wording: a plain title saying what happens, and one or two short sentences. */
const CAROUSEL: Record<string, { title: string; text: string }> = {
  goal: { title: "Turn an email into a goal", text: "Dana emails asking for a proposal by Thursday. Mate-E spots her reply, and one sentence makes it a goal with its due date." },
  agent: { title: "A background agent takes it from there", text: "Working from your project's context, it builds and manages the plan's goals and writes the documentation, with sources, while you get on with your day." },
  steps: { title: "Get a step-by-step plan", text: "Each goal becomes clear steps, each with a free time slot. Change anything before you add it." },
  week: { title: "See it fit into your week", text: "The steps land between your meetings. Check them off and the goal moves forward." },
  notes: { title: "Drop in your notes", text: "Meeting notes, PDFs, slides or photos. Mate-E pulls out the decisions, dates and next steps." },
  draft: { title: "Get the finished draft", text: "The proposal is written from your notes. Edit it, then download it as Word or PDF." },
  slides: { title: "Turn it into slides", text: "The same work becomes a deck with speaker notes, ready to download as PowerPoint." },
  send: { title: "Send it back by email", text: "Mate-E writes the email to Dana from your notes. Send it now or later through Gmail, and if she goes quiet, a nudge is drafted for you." },
};

/** The same steps, for the homepage carousel. */
export const WORKFLOW: WorkflowPhase[] = PHASES.map((phase) => ({
  id: phase.id,
  name: phase.name,
  purpose: phase.purpose,
  icon: phase.icon,
  steps: phase.steps.map((step) => ({ id: step.id, title: CAROUSEL[step.id]?.title ?? step.title, text: CAROUSEL[step.id]?.text ?? step.text, preview: step.preview })),
}));

export default function Walkthrough() {
  return (
    <section id="walkthrough" aria-labelledby="walkthrough-heading" className="scroll-mt-24">
      <Reveal className="text-center">
        <h2 id="walkthrough-heading" className="text-balance text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">Walkthrough: one proposal, from Do to Plan to Capture</h2>
      </Reveal>

      <Reveal effect="pop" className="mt-6">
        <WorkflowDiagram />
      </Reveal>

      {PHASES.map((phase) => (
        <section key={phase.id} id={`phase-${phase.id}`} aria-labelledby={`phase-${phase.id}-heading`} className="scroll-mt-24 pt-10 sm:pt-12">
          <Reveal>
            <div className="flex items-center gap-4">
              <PhaseIcon path={phase.icon} />
              <h3 id={`phase-${phase.id}-heading`} className="text-2xl font-semibold leading-tight tracking-tight text-teal-950 sm:text-3xl">
                {phase.name}: <span className="font-medium text-teal-700">{phase.purpose.charAt(0).toLowerCase() + phase.purpose.slice(1)}</span>
              </h3>
            </div>
          </Reveal>
          <ol start={numberOf(phase.steps[0].id)} className="mt-5 space-y-6 sm:space-y-8">
            {phase.steps.map((step) => {
              const number = numberOf(step.id);
              const flipped = number % 2 === 0;
              return (
                <li key={step.id} id={`step-${step.id}`} className="scroll-mt-24">
                  <Reveal>
                    <div className={`ai-card grid grid-cols-1 items-center gap-5 rounded-[2rem] border border-teal-100 bg-white p-5 shadow-sm sm:p-8 lg:gap-10 ${flipped ? "lg:grid-cols-[1.9fr_1fr]" : "lg:grid-cols-[1fr_1.9fr]"}`}>
                      <div className={flipped ? "lg:order-2" : ""}>
                        <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-full bg-teal-600 text-lg font-semibold text-white">{number}</span>
                        <h4 className="mt-3 text-balance text-2xl font-semibold leading-tight tracking-tight text-teal-950">{step.title}</h4>
                        <p className="mt-2 text-base leading-7 text-slate-700">{step.text}</p>
                      </div>
                      <div className="min-w-0">{step.preview}</div>
                    </div>
                  </Reveal>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </section>
  );
}

function PhaseIcon({ path }: { path: string }) {
  return (
    <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-600 to-indigo-500 text-white shadow-md">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6"><path d={path} /></svg>
    </span>
  );
}

/** The three pages in order, each listing its steps as links, and a line back to Do for the next job. */
function WorkflowDiagram() {
  return (
    <nav aria-label="Workflow, step by step" className="ai-card ai-ring rounded-[2rem] border border-teal-100 bg-white p-5 shadow-sm sm:p-8">
      <ol className="grid gap-9 lg:grid-cols-3 lg:gap-12">
        {PHASES.map((phase, index) => (
          <li key={phase.id} className="relative rounded-3xl border border-teal-100 bg-teal-50/50 p-4 sm:p-5">
            <a href={`#phase-${phase.id}`} className="flex items-center gap-3 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-600">
              <PhaseIcon path={phase.icon} />
              <span>
                <span className="block text-xl font-semibold leading-tight text-teal-950">{phase.name}</span>
                <span className="block text-sm text-slate-700">{phase.purpose}</span>
              </span>
            </a>
            <ol className="mt-3">
              {phase.steps.map((step) => (
                <li key={step.id}>
                  <a href={`#step-${step.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2 font-medium text-teal-950 hover:bg-white focus-visible:outline-2 focus-visible:outline-teal-600">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-teal-300 bg-white text-sm font-semibold text-teal-800">{numberOf(step.id)}</span>
                    {step.name}
                  </a>
                </li>
              ))}
            </ol>
            {index < PHASES.length - 1 ? (
              <svg aria-hidden="true" viewBox="0 0 36 16" fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" className="absolute left-1/2 top-full mt-2.5 h-4 w-9 -translate-x-1/2 rotate-90 text-teal-500 lg:left-full lg:top-1/2 lg:ml-1.5 lg:mt-0 lg:-translate-y-1/2 lg:translate-x-0 lg:rotate-0">
                <path d="M3 8h29m-7-6 7 6-7 6" />
              </svg>
            ) : null}
          </li>
        ))}
      </ol>
      <div className="mx-[16.6%] mt-3 hidden lg:block">
        <svg aria-hidden="true" viewBox="0 0 100 20" preserveAspectRatio="none" className="h-7 w-full text-indigo-400" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="5 5" strokeLinecap="round">
          <path d="M100 0v10q0 8-3 8H3q-3 0-3-8V1" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <p className="mt-4 text-balance text-center text-sm font-medium text-indigo-900 lg:mt-1.5">Then back to Do for the next job</p>
    </nav>
  );
}

/** The Capture page with rough notes and files added, ready to be turned into a document. */
function CapturePreview() {
  return (
    <BrowserFrame url="mate-e.com/capture" label="Preview of the Mate-E Capture page: rough notes from a call with Wrenfield Interiors, with a PDF and a photo added, about to become a document">
      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-[10px]">
          <span className="rounded-md bg-white px-2 py-1 font-semibold text-teal-900 shadow-sm">Briefing</span>
          <span className="px-2 py-1 font-semibold text-slate-600">Presentation</span>
        </div>
        <div className="mt-2.5 rounded-lg border border-slate-200 bg-amber-50/60 p-3 text-[11px] leading-5 text-slate-700">
          call w/ Dana @ Wrenfield<br />
          clients keep emailing for updates!! 4 threads per job<br />
          wants 1 place to check progress… portal?<br />
          simple sign in. live by Jan 15
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-medium text-slate-700"><span className="mr-1 rounded bg-red-500 px-1 text-[8px] font-bold text-white">PDF</span>Current process</span>
          <span className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-medium text-slate-700"><span className="mr-1 rounded bg-sky-500 px-1 text-[8px] font-bold text-white">JPG</span>Whiteboard</span>
          <span className="ml-auto rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-3 py-1 text-[10px] font-medium text-white">Write it up</span>
        </div>
      </div>
    </BrowserFrame>
  );
}
