import { ArtDirectedImage } from "./art-directed-image";
import { landingAssets } from "./landing-assets";

/** Landing H1 "Rock Paper Scissors", visually carried by the A-02 logo artwork (RPS-010 OP-07). */
export function LandingLogo() {
  return (
    <h1 className="landing-logo">
      <ArtDirectedImage
        desktop={landingAssets.logoDesktop}
        portrait={landingAssets.logoMobile}
        alt="Rock Paper Scissors"
        eager
      />
    </h1>
  );
}
