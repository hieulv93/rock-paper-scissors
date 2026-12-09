import { ArtDirectedImage } from "./art-directed-image";
import { landingAssets } from "./landing-assets";

/**
 * Landing H1 "Rock Paper Scissors" (RPS-010 OP-07). The A-02 artwork (crown, burst, white plate) is an image;
 * the three words are HTML text overlaid at the artwork's original Bangers size, colour, outline and position,
 * so the heading's accessible name comes from its own text.
 */
export function LandingLogo() {
  return (
    <h1 className="landing-logo">
      <ArtDirectedImage desktop={landingAssets.logoDesktop} portrait={landingAssets.logoMobile} alt="" eager />
      <span className="landing-logo__word landing-logo__word--rock">Rock</span>{" "}
      <span className="landing-logo__word landing-logo__word--paper">Paper</span>{" "}
      <span className="landing-logo__word landing-logo__word--scissors">Scissors</span>
    </h1>
  );
}
