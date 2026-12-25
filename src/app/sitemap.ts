import type { MetadataRoute } from "next";
import {
  DATA_DELETION_PATH,
  INDEXABLE_PATHS,
  LEGAL_LAST_UPDATED,
  PRIVACY_LAST_UPDATED,
  PRIVACY_POLICY_PATH,
  TERMS_LAST_UPDATED,
  TERMS_PATH,
  canonicalUrl,
} from "@/features/legal/legal-links";

/** The content date of each legal page; the home page has none, so it gets no lastModified rather than a guess. */
const LAST_MODIFIED: Partial<Record<(typeof INDEXABLE_PATHS)[number], string>> = {
  [PRIVACY_POLICY_PATH]: PRIVACY_LAST_UPDATED.iso,
  [TERMS_PATH]: TERMS_LAST_UPDATED.iso,
  [DATA_DELETION_PATH]: LEGAL_LAST_UPDATED.iso,
};

/**
 * /sitemap.xml: only the public, indexable pages (the home page with Computer Mode and the three legal pages), on the
 * canonical origin the pages themselves declare (SITE_ORIGIN). Online, Admin, auth and API routes are not listed: they
 * need a session or are marked noindex.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return INDEXABLE_PATHS.map((path) => {
    const lastModified = LAST_MODIFIED[path];
    return { url: canonicalUrl(path === "/" ? "" : path), ...(lastModified ? { lastModified } : {}) };
  });
}
