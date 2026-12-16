import { homepageBanner, homepageBannerWebP } from "./landing-assets";
import { ResponsiveWebPArtDirectedImage } from "./responsive-webp-image";

/** Landing H1 "Rock Paper Scissors": the approved banner, always whole and at its own proportions. Its title is artwork. */
export function LandingBanner() {
  return (
    <h1 className="landing-banner">
      <ResponsiveWebPArtDirectedImage
        variants={homepageBannerWebP}
        desktop={homepageBanner}
        portrait={homepageBanner}
        alt="Rock Paper Scissors"
        eager
        className="landing-banner__art"
      />
    </h1>
  );
}
