import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// RPS-010 §13.2 (OP-10): Bangers Regular 400, SIL OFL 1.1 (licence: ./fonts/OFL.txt).
// Only for the ROCK PAPER SCISSORS logo lettering on the Landing (.landing-logo__word in globals.css).
const bangers = localFont({
  src: "./fonts/Bangers-Regular.ttf",
  weight: "400",
  style: "normal",
  display: "swap",
  variable: "--font-bangers",
});

// Barlow Condensed Bold 700, SIL OFL 1.1 (licence: ./fonts/BarlowCondensed-OFL.txt). Upright: headings, labels
// and main actions of every screen (--font-display and --font-result in globals.css, --online-title in online.css).
const barlowCondensed = localFont({
  src: "./fonts/BarlowCondensed-Bold.ttf",
  weight: "700",
  style: "normal",
  display: "swap",
  variable: "--font-barlow-condensed",
});

export const metadata: Metadata = {
  title: "RPS ARENA",
  applicationName: "RPS ARENA",
  description: "Play Rock, Paper, Scissors against the computer.",
  // favicon.ico, icon.png and apple-icon.png in this folder are the official brand icons (docs/brand/BRAND_GUIDELINES.md);
  // Next.js emits their <link> tags automatically.
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${bangers.variable} ${barlowCondensed.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
