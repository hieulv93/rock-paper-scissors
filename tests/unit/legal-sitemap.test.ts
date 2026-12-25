import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

describe("sitemap.xml and robots.txt", () => {
  it("the sitemap lists exactly the indexable public pages, on the canonical origin, with the legal content dates", () => {
    expect(sitemap()).toEqual([
      { url: "https://rpsarenaonline.com" },
      { url: "https://rpsarenaonline.com/privacy-policy", lastModified: "2026-12-25" },
      { url: "https://rpsarenaonline.com/terms", lastModified: "2026-12-25" },
      { url: "https://rpsarenaonline.com/data-deletion", lastModified: "2026-12-22" },
    ]);
    const urls = sitemap().map((entry) => entry.url);
    for (const privatePath of ["/admin", "/online", "/auth", "/api"]) {
      expect(urls.some((url) => new URL(url).pathname.startsWith(privatePath))).toBe(false);
    }
  });

  it("robots.txt allows the site, keeps crawlers out of Admin, API and sign-in routes, and names the sitemap", () => {
    expect(robots()).toEqual({
      rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/auth/"] },
      sitemap: "https://rpsarenaonline.com/sitemap.xml",
    });
  });
});
