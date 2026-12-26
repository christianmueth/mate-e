import type { WorkflowPhase } from "@/components/WorkflowCarousel";

/**
 * One sample job, a proposal for Wrenfield Interiors, taken through Do, then Plan, then Capture:
 * from Dana's email to sending the work back. Shown by WorkflowCarousel on the homepage and the
 * About page, each step with a screen recording of the real app. Each phase's `icon` is the path of a 24x24 outline icon, the same one the app's tabs use.
 */
export const WORKFLOW: WorkflowPhase[] = [
  {
    id: "do",
    name: "Do",
    purpose: "Say what you need",
    icon: "M13 3 5 13h6l-1 8 8-10h-6l1-8Z",
    steps: [
      { id: "thin-email", title: "Draft an email from a few words", text: "Type a few words, even without a name or a time. Mate-E writes the email without making anything up: what it doesn't know is left as a clear blank, like [day and time], and picking who it's to fills in their name.", clip: "thin", label: "Recording of Mate-E's Write an email: typing \u201cmove our thursday call to next week\u201d, getting a draft with a [day and time] blank, picking Dana from contacts so the greeting says Hi Dana, then filling in Tuesday at 10" },
      { id: "goal", title: "Turn an email into a goal", text: "Dana emails asking for a proposal by Thursday. Mate-E spots her reply, and one sentence makes it a goal with its due date.", clip: "do", label: "Recording of the Mate-E Do page: typing \u201cMake Dana's proposal a goal for Thursday\u201d to the assistant, which adds the goal with its due date" },
      { id: "agent", title: "A background agent takes it from there", text: "Working from your project's context, it builds and manages the plan's goals and writes the documentation, with sources, while you get on with your day.", clip: "agent", label: "Recording of a background job in Mate-E: it searches the web and reads pricing pages, then delivers a document comparing client portal options and suggests next goals" },
    ],
  },
  {
    id: "plan",
    name: "Plan",
    purpose: "Make time for it",
    icon: "M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z",
    steps: [
      { id: "steps", title: "Get a step-by-step plan", text: "Each goal becomes clear steps, each with a free time slot. Change anything before you add it.", clip: "steps", label: "Recording of the Mate-E Plan page: picking the Wrenfield proposal goal and building a plan of four steps, each with a free time slot, then adding them to the calendar" },
      { id: "week", title: "See it fit into your week", text: "The steps land between your meetings. Check them off and the goal moves forward.", clip: "week", label: "Recording of the week view in Mate-E, with the proposal's steps booked between existing meetings" },
    ],
  },
  {
    id: "capture",
    name: "Capture",
    purpose: "Get it finished",
    icon: "M12 4v11m0 0-4-4m4 4 4-4M5 19h14",
    steps: [
      { id: "notes", title: "Drop in your notes", text: "Meeting notes, PDFs, slides or photos. Mate-E pulls out the decisions, dates and next steps.", clip: "capture", label: "Recording of the Mate-E Capture page: typing rough notes from a call with Dana and saving them as a capture briefing" },
      { id: "draft", title: "Get the finished draft", text: "The proposal is written from your notes. Edit it, then download it as Word or PDF.", clip: "draft", label: "Recording of a proposal in Mate-E: asking the assistant to tighten it up, then applying the shorter version" },
      { id: "slides", title: "Turn it into slides", text: "The same work becomes a deck with speaker notes, ready to download as PowerPoint.", clip: "deck", label: "Recording of a presentation in Mate-E: stepping through four slides, changing the theme, ready to download as PowerPoint" },
      { id: "send", title: "Send it back by email", text: "Mate-E writes the email to Dana from your notes. Send it now or later through Gmail, and if she goes quiet, a nudge is drafted for you.", clip: "email", label: "Recording of Mate-E's email follow-ups: Gmail connected, a nudge to Sam drafted, switched to a friendly tone, ready to send" },
    ],
  },
];

