import type { MetadataRoute } from "next";
import { canonicalUrl } from "@/features/legal/legal-links";

/**
 * /robots.txt: crawling is allowed except for the Admin area, the API and the sign-in routes, which have nothing to index.
 * The Online pages stay crawlable so that their own noindex is seen. The sitemap is on the canonical origin.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/auth/"] },
    sitemap: canonicalUrl("/sitemap.xml"),
  };
}
