import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // Link previews: X reads any page someone shares, and its image.
      { userAgent: "Twitterbot", allow: "/" },
      {
        userAgent: "*",
        allow: "/",
        // Signed-in app pages and APIs: they redirect visitors to the homepage, so crawling them wastes budget.
        disallow: ["/api/", "/do", "/plan", "/capture", "/briefings", "/presentations", "/deck", "/account", "/admin", "/reasoning", "/share", "/calendar-test", "/sign-in", "/sign-up"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
