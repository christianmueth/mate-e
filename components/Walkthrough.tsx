import type { WorkflowPhase } from "@/components/WorkflowCarousel";
import { AgentPlanPreview, BrowserFrame, demoAt, DocumentPreview, GoalChatPreview, PresentationPreview, SendEmailPreview, StepPlanPreview, WeekPreview } from "@/components/ProductPreviews";

/**
 * One sample job, a proposal for Wrenfield Interiors, taken through Do, then Plan, then Capture:
 * from Dana's email to sending the work back. Shown by WorkflowCarousel on the homepage and the
 * About page. Each phase's `icon` is the path of a 24x24 outline icon, the same one the app's tabs use.
 */
export const WORKFLOW: WorkflowPhase[] = [
  {
    id: "do",
    name: "Do",
    purpose: "Say what you need",
    icon: "M13 3 5 13h6l-1 8 8-10h-6l1-8Z",
    steps: [
      { id: "goal", title: "Turn an email into a goal", text: "Dana emails asking for a proposal by Thursday. Mate-E spots her reply, and one sentence makes it a goal with its due date.", preview: <GoalChatPreview /> },
      { id: "agent", title: "A background agent takes it from there", text: "Working from your project's context, it builds and manages the plan's goals and writes the documentation, with sources, while you get on with your day.", preview: <AgentPlanPreview /> },
    ],
  },
  {
    id: "plan",
    name: "Plan",
    purpose: "Make time for it",
    icon: "M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z",
    steps: [
      { id: "steps", title: "Get a step-by-step plan", text: "Each goal becomes clear steps, each with a free time slot. Change anything before you add it.", preview: <StepPlanPreview /> },
      { id: "week", title: "See it fit into your week", text: "The steps land between your meetings. Check them off and the goal moves forward.", preview: <WeekPreview /> },
    ],
  },
  {
    id: "capture",
    name: "Capture",
    purpose: "Get it finished",
    icon: "M12 4v11m0 0-4-4m4 4 4-4M5 19h14",
    steps: [
      { id: "notes", title: "Drop in your notes", text: "Meeting notes, PDFs, slides or photos. Mate-E pulls out the decisions, dates and next steps.", preview: <CapturePreview /> },
      { id: "draft", title: "Get the finished draft", text: "The proposal is written from your notes. Edit it, then download it as Word or PDF.", preview: <DocumentPreview /> },
      { id: "slides", title: "Turn it into slides", text: "The same work becomes a deck with speaker notes, ready to download as PowerPoint.", preview: <PresentationPreview /> },
      { id: "send", title: "Send it back by email", text: "Mate-E writes the email to Dana from your notes. Send it now or later through Gmail, and if she goes quiet, a nudge is drafted for you.", preview: <SendEmailPreview /> },
    ],
  },
];

/** The Capture page with rough notes and files added, ready to be turned into a document. */
function CapturePreview() {
  return (
    <BrowserFrame url="mate-e.com/capture" label="Preview of the Mate-E Capture page: rough notes from a call with Wrenfield Interiors, with a PDF and a photo added, about to become a document" cursor={[{ at: 4.3, target: "write", click: true }]}>
      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-[10px]">
          <span className="rounded-md bg-white px-2 py-1 font-semibold text-teal-900 shadow-sm">Briefing</span>
          <span className="px-2 py-1 font-semibold text-slate-600">Presentation</span>
        </div>
        <div className="mt-2.5 rounded-lg border border-slate-200 bg-amber-50/60 p-3 text-[11px] leading-5 text-slate-700">
          {["call w/ Dana @ Wrenfield", "clients keep emailing for updates!! 4 threads per job", "wants 1 place to check progress… portal?", "simple sign in. live by Jan 15"].map((line, index) => (
            <span key={line} className="demo-type block w-fit" style={demoAt(0.3 + index * 0.8, 0.7, 30)}>{line}</span>
          ))}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="demo-pop rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-medium text-slate-700" style={demoAt(3.6)}><span className="mr-1 rounded bg-red-500 px-1 text-[8px] font-bold text-white">PDF</span>Current process</span>
          <span className="demo-pop rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-medium text-slate-700" style={demoAt(3.9)}><span className="mr-1 rounded bg-sky-500 px-1 text-[8px] font-bold text-white">JPG</span>Whiteboard</span>
          <span data-demo="write" className="demo-press ml-auto rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-3 py-1 text-[10px] font-medium text-white" style={demoAt(5)}>Write it up</span>
        </div>
      </div>
    </BrowserFrame>
  );
}
