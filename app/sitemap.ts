import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/**
 * Google ignores priority and changefreq, but uses lastModified when it is accurate.
 * Update a page's date here only when its content changes meaningfully.
 */
const PAGES: Array<{ path: string; lastModified: string }> = [
  { path: "/", lastModified: "2026-12-21" },
  { path: "/about", lastModified: "2026-12-21" },
  { path: "/pricing", lastModified: "2026-12-24" },
  { path: "/support", lastModified: "2026-12-24" },
  { path: "/privacy", lastModified: "2026-12-19" },
  { path: "/terms", lastModified: "2026-12-13" },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map((page) => ({ url: `${SITE_URL}${page.path}`, lastModified: page.lastModified }));
}
