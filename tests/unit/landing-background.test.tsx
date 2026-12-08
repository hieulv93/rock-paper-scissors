import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LandingBackground } from "@/features/game/components/landing/landing-background";

afterEach(() => cleanup());

const file = (srcSet: string | null) => {
  const urls = (srcSet ?? "").split(",").map((entry) => decodeURIComponent(entry.trim().split(" ")[0]));
  const names = new Set(urls.map((u) => new URL(u, "http://x").searchParams.get("url")));
  return [...names];
};

describe("RPS-015 Landing background groups", () => {
  it("§6: selects BG-02, BG-01, BG-03, then BG-04, in that order of precedence", () => {
    const { container } = render(<LandingBackground />);
    const sources = [...container.querySelectorAll("picture > source")];
    const img = container.querySelector("picture > img");

    expect(sources.map((s) => s.getAttribute("media"))).toEqual([
      "(min-width: 768px) and (orientation: landscape) and (min-aspect-ratio: 19/10)",
      "(min-width: 768px) and (orientation: landscape)",
      "(min-width: 768px) and (orientation: portrait)",
    ]);
    expect(sources.map((s) => file(s.getAttribute("srcset")))).toEqual([
      ["/images/landing/BG-02-desktop-widescreen-3840x1600.png"],
      ["/images/landing/A-01a-background-landscape-1672x941.png"],
      ["/images/landing/BG-03-tablet-portrait-2048x2732.png"],
    ]);
    expect(file(img!.getAttribute("srcset"))).toEqual(["/images/landing/BG-04-mobile-portrait-1290x2796.png"]);
  });

  it("keeps BG-01 unchanged (100vw) and gives cover-aware sizes to the new groups", () => {
    const { container } = render(<LandingBackground />);
    const sources = [...container.querySelectorAll("picture > source")];
    expect(sources.map((s) => s.getAttribute("sizes"))).toEqual([
      "(min-aspect-ratio: 12/5) 100vw, 240vh",
      "100vw",
      "(min-aspect-ratio: 2048/2732) 100vw, 75vh",
    ]);
    expect(container.querySelector("picture > img")).toHaveAttribute("sizes", "(max-aspect-ratio: 1290/2796) 46.14vh, 100vw");
  });

  it("offers the same responsive widths for every group (no image larger than 3840w)", () => {
    const { container } = render(<LandingBackground />);
    const widths = (srcSet: string | null) => (srcSet ?? "").split(",").map((entry) => entry.trim().split(" ")[1]);
    const all = [...container.querySelectorAll("picture > source, picture > img")].map((el) => widths(el.getAttribute("srcset")));
    for (const w of all) expect(w).toEqual(all[1]);
    expect(all[1].at(-1)).toBe("3840w");
  });

  it("stays decorative: hidden from assistive technology with empty alt text", () => {
    const { container } = render(<LandingBackground />);
    const img = container.querySelector(".landing-bg img");
    expect(img).toHaveAttribute("alt", "");
    expect(img!.closest("[aria-hidden='true']")).not.toBeNull();
  });
});
