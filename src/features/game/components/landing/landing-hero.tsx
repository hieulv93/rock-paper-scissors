import { HOMEPAGE_DESKTOP_MEDIA, homepageArtwork } from "./landing-assets";

const { desktop, mobile } = homepageArtwork;
const srcSet = (files: readonly { src: string; width: number }[]) => files.map((file) => `${file.src} ${file.width}w`).join(", ");

/** Width of the whole PNG on screen (globals.css --u), so the browser picks the file for its size and pixel density. */
const DESKTOP_SIZES = "max(100vw, min(159.8vw, 283.9vh, 2672px))";
const MOBILE_SIZES = "min(153.2vw, 86.2vh)";

/**
 * Landing H1 "Rock Paper Scissors": the PNG composition of the device (decorative) and, over it in the same frame, the
 * lettering as vectors. Served as-is: no re-encoding.
 */
export function LandingHero() {
  return (
    <h1 className="landing-hero" data-testid="landing-hero">
      <picture>
        <source media={HOMEPAGE_DESKTOP_MEDIA} srcSet={srcSet(desktop.png)} sizes={DESKTOP_SIZES} width={desktop.width} height={desktop.height} />
        <img
          src={mobile.png[0].src}
          srcSet={srcSet(mobile.png)}
          sizes={MOBILE_SIZES}
          width={mobile.width}
          height={mobile.height}
          alt=""
          decoding="async"
          loading="eager"
          fetchPriority="high"
          className="landing-hero__layer"
        />
      </picture>
      <picture>
        <source media={HOMEPAGE_DESKTOP_MEDIA} srcSet={desktop.lettering} width={desktop.width} height={desktop.height} />
        <img
          src={mobile.lettering}
          width={mobile.width}
          height={mobile.height}
          alt="Rock Paper Scissors"
          decoding="async"
          loading="eager"
          fetchPriority="high"
          className="landing-hero__layer"
        />
      </picture>
    </h1>
  );
}
