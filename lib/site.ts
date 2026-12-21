import type { Metadata } from "next";

/** Public site facts shared by metadata, the sitemap and structured data. */
export const SITE_URL = "https://mate-e.com";
export const SITE_NAME = "Mate-E";

export const HOME_TITLE = "AI Personal Assistant That Does Your Work | Mate-E";
export const HOME_DESCRIPTION =
  "Mate-E, your personal AI assistant for work, writes emails, creates documents, researches topics, builds presentations and plans your projects. Free to start.";

export const ABOUT_TITLE = "AI Productivity Software for Consultants & Small Businesses | Mate-E";
export const ABOUT_DESCRIPTION =
  "AI productivity software that does the work: emails, documents, cited research and presentations, plus AI project management, tasks and client follow-ups.";

/** The homepage's title and text when it is shared on X, LinkedIn, Slack and so on. */
export const SHARE_TITLE = "Mate-E | AI that does your work";
export const SHARE_DESCRIPTION = "Write emails, create documents, research topics and build presentations, all in one AI workspace. Free to start.";
/** Give the file a new name when the image changes, so apps that saved the old one fetch it again. */
export const SHARE_IMAGE = { url: "/share-card-2.jpg", type: "image/jpeg", width: 1200, height: 630, alt: "Mate-E: AI that does your work. Emails, documents, research and presentations. Try it free at mate-e.com" };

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
