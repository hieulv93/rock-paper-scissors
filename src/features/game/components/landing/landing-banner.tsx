import { DESKTOP_COMPOSITION_MEDIA, homepageBanner, homepageBannerLettering, homepageBannerWebP } from "./landing-assets";

const mask = `url("${homepageBannerWebP.mask}")`;

/**
 * Landing H1 and the page's only logo: the approved banner, whole and at its own proportions, without a frame. The mask lets
 * its background run into the page's. Desktop always gets the full-size file; elsewhere the browser picks the file that is
 * large enough for the screen's width and pixel density (the banner spans the screen).
 */
export function LandingBanner() {
  return (
    <h1 className="landing-banner">
      <picture>
        <source media={DESKTOP_COMPOSITION_MEDIA} srcSet={homepageBannerWebP.full} />
        <img
          src={homepageBannerWebP.full}
          srcSet={`${homepageBannerWebP.mobile} 1290w, ${homepageBannerWebP.full} 2172w`}
          sizes="100vw"
          width={homepageBanner.width}
          height={homepageBanner.height}
          alt="RPS ARENA – Rock Paper Scissors"
          decoding="async"
          loading="eager"
          fetchPriority="high"
          style={{ maskImage: mask, WebkitMaskImage: mask }}
        />
      </picture>
      {/* Plain <img>: a static SVG, laid exactly over the banner. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={homepageBannerLettering}
        width={homepageBanner.width}
        height={homepageBanner.height}
        alt=""
        aria-hidden="true"
        decoding="async"
        loading="eager"
        className="landing-banner__lettering"
      />
    </h1>
  );
}
