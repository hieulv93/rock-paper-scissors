import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// RPS-010 §13.2 (OP-10): Bangers Regular 400, SIL OFL 1.1 (licence: ./fonts/OFL.txt).
// Display use only; the face carries its own slant, so no synthetic italic is applied.
const bangers = localFont({
  src: "./fonts/Bangers-Regular.ttf",
  weight: "400",
  style: "normal",
  display: "swap",
  variable: "--font-bangers",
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
      className={`${bangers.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
