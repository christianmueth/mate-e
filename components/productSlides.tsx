import type { CarouselSlide } from "@/components/ProductCarousel";
import { CalendarPreview, CaptureBriefingPreview, EmailPreview, PlannerPreview } from "@/components/ProductPreviews";

/**
 * The product tour shown in the carousel on the homepage and the About page:
 * one H2 per slide, with what it does, an example, and a live preview of the page.
 */
export const PRODUCT_SLIDES: CarouselSlide[] = [
  {
    id: "ai-project-planner",
    tab: "Project planner",
    title: "AI Project Planner & Task Manager",
    body: "Keep every project, goal and to-do in one place. Mate-E is an AI project planner that breaks big goals into clear next steps, and an AI task manager that adds, moves and prioritizes tasks for you when you ask in plain words. Each project remembers its own notes and decisions, so you never have to re-explain the context.",
    example: "Ask \u201cWhat should I do next?\u201d and Mate-E looks at your goals and deadlines, picks the next task, and can book time for it, with Undo on every change.",
    preview: <PlannerPreview />,
  },
  {
    id: "ai-calendar-assistant",
    tab: "Calendar",
    title: "AI Calendar Assistant & Daily Planner",
    body: "Turn plans into time on your calendar. The AI calendar assistant finds free slots in your working hours around your meetings and books focused work before your deadlines. It connects with Google Calendar both ways, and as a daily planner it sends a morning briefing that puts your top priorities on the day.",
    example: "Tell Mate-E the final report needs three hours by Friday at 5 PM. It suggests blocks that avoid your meetings, you adjust any of them, and they go on your calendar.",
    preview: <CalendarPreview />,
  },
  {
    id: "ai-email-assistant",
    tab: "Email follow-ups",
    title: "AI Email Assistant & Client Follow-Up Tracker",
    body: "Write emails in your own voice and never lose track of a reply. The AI email assistant drafts messages from a few points, and the client follow-up tracker watches Gmail for answers from the people you are waiting on, tells you when they reply, and drafts the nudge when it\u2019s your turn.",
    example: "Send a proposal and add \u201cremind me if they don\u2019t reply.\u201d If the client hasn\u2019t answered by then, Mate-E reminds you with a follow-up email ready to review and send.",
    preview: <EmailPreview />,
  },
  {
    id: "ai-capture-briefings",
    tab: "Capture briefings",
    title: "AI Capture Briefings & Document Drafts",
    body: "Turn notes, PDFs, slides, links and videos into a briefing you can edit and export. Mate-E pulls out the summary, key decisions and action items, and drafts proposals, emails, checklists and slide presentations from the same material.",
    example: "Paste your notes from a client call and a link to their website. Mate-E writes a briefing with the decisions and next steps, and you ask it to tighten it up before you share it.",
    preview: <CaptureBriefingPreview />,
  },
];
