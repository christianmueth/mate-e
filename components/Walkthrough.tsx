import type { ReactNode } from "react";
import { BrowserFrame, CalendarPreview, DocumentPreview, EmailPreview, PlannerPreview, PresentationPreview } from "@/components/ProductPreviews";
import Reveal from "@/components/Reveal";

/** `icon` is the path of a 24x24 outline icon. */
type Step = { id: string; name: string; title: string; text: string; icon: string; preview: ReactNode };

/** One sample job, a proposal for Wrenfield Interiors, followed from first note to reply. */
const STEPS: Step[] = [
  { id: "capture", name: "Capture", title: "Drop in what you have", text: "Add your meeting notes, PDFs, slides or photos. Messy is fine: Mate-E reads them and pulls out the decisions, dates and next steps.", icon: "M12 4v11m-4.500-4.500L12 15l4.500-4.500M4 19h16", preview: <CapturePreview /> },
  { id: "plan", name: "Plan", title: "See what comes next", text: "Your goal becomes a project plan with clear steps, in order. Ask your AI assistant what to do next and it tells you why.", icon: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01", preview: <PlannerPreview /> },
  { id: "schedule", name: "Schedule", title: "Get the time booked", text: "Say how many hours the work needs and when it is due. Mate-E finds the gaps between your meetings and blocks out the time.", icon: "M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z", preview: <CalendarPreview /> },
  { id: "write", name: "Write", title: "Open a finished draft", text: "The proposal is written from your notes. Change it yourself or ask for an edit, then download it as Word or PDF.", icon: "M7 3h7l5 5v13H6V3h1Zm7 0v5h5M9 13h6m-6 4h6", preview: <DocumentPreview /> },
  { id: "present", name: "Present", title: "Turn it into slides", text: "The same work becomes a presentation with speaker notes, ready for the room. Pick a color theme and download it as PowerPoint.", icon: "M4 4h16v11H4V4Zm8 11v5m-4 0h8M8 11V9m4 2V7m4 4v-1", preview: <PresentationPreview /> },
  { id: "follow-up", name: "Follow up", title: "Send it, and hear back", text: "Mate-E drafts the email and you approve it. Connect Gmail and it watches for the reply, then drafts your follow-up if nobody answers.", icon: "M4 6h16v12H4V6Zm0 1 8 6 8-6", preview: <EmailPreview /> },
];

export const WALKTHROUGH_STEPS = STEPS.length;

export default function Walkthrough() {
  return (
    <section id="walkthrough" aria-labelledby="walkthrough-heading" className="scroll-mt-24">
      <Reveal className="text-center">
        <h2 id="walkthrough-heading" className="text-2xl font-semibold tracking-tight text-teal-950 sm:text-3xl">Walkthrough: one proposal, start to finish</h2>
      </Reveal>

      <Reveal effect="pop" className="mt-6">
        <WorkflowDiagram />
      </Reveal>

      <ol className="mt-8 space-y-6 sm:space-y-8">
        {STEPS.map((step, index) => (
          <li key={step.id} id={`step-${step.id}`} className="scroll-mt-24">
            <Reveal>
              <div className={`ai-card grid grid-cols-1 items-center gap-5 rounded-[2rem] border border-teal-100 bg-white p-5 shadow-sm sm:p-8 lg:gap-10 ${index % 2 ? "lg:grid-cols-[1.9fr_1fr]" : "lg:grid-cols-[1fr_1.9fr]"}`}>
                <div className={index % 2 ? "lg:order-2" : ""}>
                  <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-full bg-teal-600 text-lg font-semibold text-white">{index + 1}</span>
                  <h3 className="mt-3 text-balance text-2xl font-semibold leading-tight tracking-tight text-teal-950 sm:text-3xl">{step.title}</h3>
                  <p className="mt-2 text-base leading-7 text-slate-700">{step.text}</p>
                </div>
                <div className="min-w-0">{step.preview}</div>
              </div>
            </Reveal>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The six steps in order, each linking to its picture, with what is learned feeding the next job. */
function WorkflowDiagram() {
  return (
    <nav aria-label="Workflow, step by step" className="ai-card ai-ring rounded-[2rem] border border-teal-100 bg-white px-4 py-6 shadow-sm sm:p-8">
      <ol className="grid grid-cols-3 gap-y-6 lg:grid-cols-6">
        {STEPS.map((step, index) => (
          <li key={step.id} className="relative flex justify-center">
            {index < STEPS.length - 1 ? (
              <svg aria-hidden="true" viewBox="0 0 60 12" preserveAspectRatio="none" className={`absolute left-[calc(50%+2rem)] top-[1.6rem] h-3 w-[calc(100%-4rem)] text-teal-400 sm:left-[calc(50%+2.4rem)] sm:w-[calc(100%-4.800rem)] ${index === 2 ? "hidden lg:block" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 6h54m-6-4 6 4-6 4" vectorEffect="non-scaling-stroke" />
              </svg>
            ) : null}
            <a href={`#step-${step.id}`} className="group flex flex-col items-center gap-2 rounded-xl text-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-600">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-600 to-indigo-500 text-white shadow-md transition-transform group-hover:-translate-y-0.5 motion-reduce:transition-none">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round" className="h-7 w-7"><path d={step.icon} /></svg>
              </span>
              <span className="text-xs font-semibold text-teal-950 sm:text-sm">{index + 1}. {step.name}</span>
            </a>
          </li>
        ))}
      </ol>
      <div className="mx-[16.6%] mt-4 lg:mx-[8.3%]">
        <svg aria-hidden="true" viewBox="0 0 100 20" preserveAspectRatio="none" className="h-7 w-full text-indigo-400" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="5 5" strokeLinecap="round">
          <path d="M100 0v10q0 8-3 8H3q-3 0-3-8V1" vectorEffect="non-scaling-stroke" />
        </svg>
        <p className="mt-1.5 text-center text-sm font-medium text-indigo-900">What it learns carries into the next job</p>
      </div>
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
