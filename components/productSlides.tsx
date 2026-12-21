import type { CarouselSlide } from "@/components/ProductCarousel";
import { CalendarPreview, DocumentPreview, EmailPreview, PlannerPreview, PresentationPreview, ResearchPreview } from "@/components/ProductPreviews";

/**
 * The product tour shown in the carousel on the homepage and the About page. The preview does the
 * explaining: beside it are only the feature's name (an H2 people search for) and what you gain.
 */
export const PRODUCT_SLIDES: CarouselSlide[] = [
  { id: "ai-email-assistant", tab: "Emails", title: "AI Email Assistant", benefit: "Stop chasing replies.", preview: <EmailPreview /> },
  { id: "ai-capture-briefings", tab: "Documents", title: "AI Document Writer", benefit: "Rough notes in. Proposal out.", preview: <DocumentPreview /> },
  { id: "ai-web-research", tab: "Research", title: "AI Web Research", benefit: "Answers you can back up.", preview: <ResearchPreview /> },
  { id: "ai-presentation-maker", tab: "Presentations", title: "AI Presentation Maker", benefit: "Walk in with the deck done.", preview: <PresentationPreview /> },
  { id: "ai-project-planner", tab: "Projects", title: "AI Project Planner & Task Manager", benefit: "Always know what\u2019s next.", preview: <PlannerPreview /> },
  { id: "ai-calendar-assistant", tab: "Calendar", title: "AI Calendar Assistant", benefit: "Make time for work that matters.", preview: <CalendarPreview /> },
];
