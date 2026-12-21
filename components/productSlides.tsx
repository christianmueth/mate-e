import type { CarouselSlide } from "@/components/ProductCarousel";
import { CalendarPreview, DocumentPreview, EmailPreview, PlannerPreview, PresentationPreview, ResearchPreview } from "@/components/ProductPreviews";

/**
 * The product tour shown in the carousel on the homepage and the About page:
 * one H2 per slide, with what it does, an example, and a live preview of the page.
 * What Mate-E makes comes first; planning and scheduling support it.
 */
export const PRODUCT_SLIDES: CarouselSlide[] = [
  {
    id: "ai-email-assistant",
    tab: "Emails",
    title: "AI Email Assistant & Client Follow-Up Tracker",
    body: "Mate-E writes your emails and follow-ups in your own voice, ready to review and send. Connect Gmail and it also tracks who you\u2019re waiting on, tells you when they reply, and drafts the next message.",
    example: "Say \u201cask Sam about the contract, friendly but direct.\u201d You get a finished email. If Sam hasn\u2019t answered in a few days, the follow-up is ready to draft too.",
    preview: <EmailPreview />,
  },
  {
    id: "ai-capture-briefings",
    tab: "Documents",
    title: "AI Document Writer for Proposals, Reports & Briefings",
    body: "Go from rough notes to a finished document. Mate-E writes proposals, plans, checklists and capture briefings from your notes, PDFs, slides and pictures. Edit them yourself or ask for changes, then download as Word or PDF.",
    example: "Paste your notes from a client call and ask for a proposal. Mate-E writes the summary, scope, timeline and next steps, and marks anything it needs from you.",
    preview: <DocumentPreview />,
  },
  {
    id: "ai-web-research",
    tab: "Research",
    title: "AI Web Research With Cited Sources",
    body: "Hand off a question and get a written answer you can check. Mate-E searches the web, writes a report and links each finding to its source. Longer research runs in the background while you do something else.",
    example: "Ask \u201cCompare scheduling tools for a five-person consulting team.\u201d You get an email when the report is ready, with sources and suggested next goals.",
    preview: <ResearchPreview />,
  },
  {
    id: "ai-presentation-maker",
    tab: "Presentations",
    title: "AI Presentation Maker & Slide Decks",
    body: "Turn notes or a document into a slide deck with speaker notes. Mate-E writes the story, picks the layouts and builds the slides. Change anything you like, then download an editable PowerPoint file.",
    example: "Paste your kickoff notes and add \u201c8 slides for the leadership team.\u201d Mate-E builds the deck, and you ask it for a stronger opening before you present.",
    preview: <PresentationPreview />,
  },
  {
    id: "ai-project-planner",
    tab: "Projects",
    title: "AI Project Planner & Task Manager",
    body: "Keep the work and the plan together. Mate-E breaks big goals into clear next steps, and adds, moves and prioritizes tasks when you ask in plain words. Each project remembers its notes and decisions, so you never re-explain.",
    example: "Ask \u201cWhat should I do next?\u201d Mate-E looks at your goals and deadlines, picks the next task, and can book time for it, with Undo on every change.",
    preview: <PlannerPreview />,
  },
  {
    id: "ai-calendar-assistant",
    tab: "Calendar",
    title: "AI Calendar Assistant & Daily Planner",
    body: "Give your work a time to get done. Mate-E finds free slots around your meetings and books focused work before your deadlines. It connects with Google Calendar both ways and sends a morning briefing with your top priorities.",
    example: "Tell Mate-E the final report needs three hours by Friday at 5 PM. It suggests blocks that avoid your meetings, you adjust any of them, and they go on your calendar.",
    preview: <CalendarPreview />,
  },
];
