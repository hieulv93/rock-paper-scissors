import type { Metadata } from "next";
import localFont from "next/font/local";
import Image from "next/image";
import Link from "next/link";
import { BRAND_NAME, brandAssets } from "@/features/brand/brand-assets";
import { OnlinePresenceProvider } from "@/features/online/components/presence-provider";
import "@/features/online/components/online.css";

// Barlow Condensed Bold 700, SIL OFL 1.1 (licence: ../fonts/BarlowCondensed-OFL.txt). Only the desktop Lobby headings and
// "Online" label use it, so it is not preloaded: other screens and mobile never download it.
const barlowCondensed = localFont({
  src: "../fonts/BarlowCondensed-Bold.ttf",
  weight: "700",
  style: "normal",
  display: "swap",
  preload: false,
  variable: "--font-barlow-condensed",
});

export const metadata: Metadata = {
  title: "RPS ARENA Online (POC)",
  robots: { index: false, follow: false },
};

/** Online area (PLAY ONLINE from Landing). Non-production WS-01/WS-02 POC; Computer Mode at "/" is unchanged. */
export default function OnlineLayout({ children }: LayoutProps<"/online">) {
  return (
    <div className={`${barlowCondensed.variable} online-shell`}>
      <main className="online-page">
        <header>
          {/* Official horizontal logo (PNG Master v1), at most 18rem wide; accessible name stays "RPS ARENA Online". */}
          <h1 className="online-heading">
            <Image {...brandAssets.horizontal} alt={BRAND_NAME} sizes="18rem" loading="eager" className="online-heading__logo" />{" "}
            <span className="online-heading__label">Online</span>
          </h1>
        </header>
        {/* WS-09: one presence connection for the Lobby, rooms and matches. */}
        <OnlinePresenceProvider>{children}</OnlinePresenceProvider>
        <footer className="online-footer">
          <Link href="/" prefetch={false} className="online-action online-action--nav">
            Back to Computer Mode
          </Link>
        </footer>
      </main>
    </div>
  );
}
