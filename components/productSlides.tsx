import type { CarouselSlide } from "@/components/ProductCarousel";

/**
 * The product tour shown in the carousel on the About page. The recording of the
 * real app does the explaining: beside it are the feature's name (an H2 people search for), what you gain and one sentence on how.
 */
export const PRODUCT_SLIDES: CarouselSlide[] = [
  { id: "ai-email-assistant", tab: "Emails", title: "AI Email Assistant", benefit: "Stop chasing replies.", detail: "Say what you need and get an email ready to send. Mate-E keeps track of who owes you an answer and drafts the follow-up.", clip: "email", label: "Recording of Mate-E's email follow-ups: Gmail connected, a nudge to Sam drafted, switched to a friendly tone, ready to send" },
  { id: "ai-capture-briefings", tab: "Documents", title: "AI Document Writer", benefit: "Rough notes in. Proposal out.", detail: "Turn notes, PDFs and photos into proposals, reports and briefings you can edit, then download as Word or PDF.", clip: "draft", label: "Recording of a proposal in Mate-E: asking the assistant to tighten it up, then applying the shorter version" },
  { id: "ai-web-research", tab: "Research", title: "AI Web Research", benefit: "Answers you can back up.", detail: "Hand off a question and get a written report, with a link to the source of each fact.", clip: "agent", label: "Recording of a background research job in Mate-E: it searches the web and reads pricing pages, then delivers a document comparing client portal options" },
  { id: "ai-presentation-maker", tab: "Presentations", title: "AI Presentation Maker", benefit: "Walk in with the deck done.", detail: "Get editable slides with speaker notes from your notes or files, then download them as PowerPoint.", clip: "deck", label: "Recording of a presentation in Mate-E: stepping through four slides, changing the theme, ready to download as PowerPoint" },
  { id: "ai-project-planner", tab: "Projects", title: "AI Project Planner & Task Manager", benefit: "Always know what\u2019s next.", detail: "Turn a goal into a step-by-step plan, track every task and ask your AI assistant what to do next.", clip: "steps", label: "Recording of the Mate-E Plan page: building a four-step plan for a goal, each step with a free time slot, then adding them to the calendar" },
  { id: "ai-calendar-assistant", tab: "Calendar", title: "AI Calendar Assistant", benefit: "Make time for work that matters.", detail: "Block time for each task around your meetings, and keep your schedule in step with Google Calendar on Premium.", clip: "week", label: "Recording of the week view in Mate-E, with a plan's steps booked between existing meetings" },
];
