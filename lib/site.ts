import type { Metadata } from "next";

/** Public site facts shared by metadata, the sitemap and structured data. */
export const SITE_URL = "https://mate-e.com";
export const SITE_NAME = "Mate-E";

export const HOME_TITLE = "AI Personal Assistant for Work & Productivity | Mate-E";
export const HOME_DESCRIPTION =
  "Meet Mate-E, your personal AI assistant for work. Generate task lists, plan projects, schedule your calendar and manage email follow-ups. Free to start.";

export const ABOUT_TITLE = "AI Productivity Software for Consultants & Small Businesses | Mate-E";
export const ABOUT_DESCRIPTION =
  "Mate-E is AI productivity software for consultants, freelancers and small businesses: AI project management, task management, AI workflow automation and client follow-up tracking with Gmail and Google Calendar.";

/** The homepage's title and text when it is shared on X, LinkedIn, Slack and so on. */
export const SHARE_TITLE = "Mate-E | AI Productivity Workspace";
export const SHARE_DESCRIPTION = "Turn your goals into actionable work. Plan projects, schedule your day and follow up with clients in one AI workspace.";
/** Give the file a new name when the image changes, so apps that saved the old one fetch it again. */
export const SHARE_IMAGE = { url: "/share-card.jpg", type: "image/jpeg", width: 1200, height: 630, alt: "Mate-E: turn your goals into actionable work. Try it free at mate-e.com" };

/**
 * Link preview tags for a page. A page's openGraph replaces the layout's instead of merging
 * with it, so pages that set their own must use this to keep the image and site name.
 */
export function shareMetadata(title: string, description: string, path: string): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    openGraph: { type: "website", siteName: SITE_NAME, title, description, url: path, images: [SHARE_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE] },
  };
}

/** Paid plan price shown in copy and structured data. */
export const PREMIUM_PRICE_USD = "11.99";
/** The same price as copy; keep in step with PREMIUM_MONTHLY_PRICE_ID in lib/stripe.ts. */
export const PREMIUM_PRICE_LABEL = `$${PREMIUM_PRICE_USD}/month`;
