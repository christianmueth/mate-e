import type { CarouselSlide } from "@/components/ProductCarousel";
import { CalendarPreview, DocumentPreview, EmailPreview, PlannerPreview, PresentationPreview, ResearchPreview } from "@/components/ProductPreviews";

/**
 * The product tour shown in the carousel on the homepage and the About page. The preview does the
 * explaining: beside it are the feature's name (an H2 people search for), what you gain and one sentence on how.
 */
export const PRODUCT_SLIDES: CarouselSlide[] = [
  { id: "ai-email-assistant", tab: "Emails", title: "AI Email Assistant", benefit: "Stop chasing replies.", detail: "Say what you need and get an email ready to send. Mate-E keeps track of who owes you an answer and drafts the follow-up.", preview: <EmailPreview /> },
  { id: "ai-capture-briefings", tab: "Documents", title: "AI Document Writer", benefit: "Rough notes in. Proposal out.", detail: "Turn notes, PDFs and photos into proposals, reports and briefings you can edit, then download as Word or PDF.", preview: <DocumentPreview /> },
  { id: "ai-web-research", tab: "Research", title: "AI Web Research", benefit: "Answers you can back up.", detail: "Hand off a question and get a written report, with a link to the source of each fact.", preview: <ResearchPreview /> },
  { id: "ai-presentation-maker", tab: "Presentations", title: "AI Presentation Maker", benefit: "Walk in with the deck done.", detail: "Get editable slides with speaker notes from your notes or files, then download them as PowerPoint.", preview: <PresentationPreview /> },
  { id: "ai-project-planner", tab: "Projects", title: "AI Project Planner & Task Manager", benefit: "Always know what\u2019s next.", detail: "Turn a goal into a step-by-step plan, track every task and ask your AI assistant what to do next.", preview: <PlannerPreview /> },
  { id: "ai-calendar-assistant", tab: "Calendar", title: "AI Calendar Assistant", benefit: "Make time for work that matters.", detail: "Block time for each task around your meetings, and keep your schedule in step with Google Calendar on Premium.", preview: <CalendarPreview /> },
];
