import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { BRAND_NAME, brandAssets } from "@/features/brand/brand-assets";
import { DATA_DELETION_PATH, PRIVACY_POLICY_PATH, SUPPORT_EMAIL, SUPPORT_MAILTO, TERMS_PATH } from "@/features/legal/legal-links";
import "@/features/legal/legal.css";

/**
 * Public legal / information pages (/privacy-policy, /terms, /data-deletion). Static, no sign-in, no Supabase, no game state:
 * the proxy (src/proxy.ts) does not match these paths, so nothing here depends on a session.
 */
export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="legal-shell">
      <header className="legal-header">
        <Link href="/" prefetch={false} className="legal-header__home" aria-label={`${BRAND_NAME} home`}>
          <Image {...brandAssets.horizontal} alt="" sizes="14rem" loading="eager" className="legal-header__logo" />
        </Link>
      </header>
      <main className="legal-main">{children}</main>
      <footer className="legal-footer">
        <nav aria-label="Legal" className="legal-footer__nav">
          <Link href="/" prefetch={false} className="legal-footer__home">
            Back to Home
          </Link>
          <ul className="legal-footer__links">
            <li>
              <Link href={PRIVACY_POLICY_PATH} prefetch={false}>
                Privacy Policy
              </Link>
            </li>
            <li>
              <Link href={TERMS_PATH} prefetch={false}>
                Terms of Service
              </Link>
            </li>
            <li>
              <Link href={DATA_DELETION_PATH} prefetch={false}>
                Data Deletion
              </Link>
            </li>
            <li>
              <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>
            </li>
          </ul>
        </nav>
      </footer>
    </div>
  );
}
