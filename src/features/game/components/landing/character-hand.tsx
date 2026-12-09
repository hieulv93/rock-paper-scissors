import { ArtDirectedImage } from "./art-directed-image";
import { landingAssets } from "./landing-assets";

/** Decorative Player (blue scissors, A-03) and Computer (red rock, A-04) characters (RPS-010 E5, E6). */
export function CharacterHand({ side }: { side: "player" | "computer" }) {
  const art =
    side === "player"
      ? { desktop: landingAssets.playerHandDesktop, portrait: landingAssets.playerHandMobile }
      : { desktop: landingAssets.computerHandDesktop, portrait: landingAssets.computerHandMobile };

  return (
    <ArtDirectedImage
      {...art}
      alt=""
      eager
      testId={`${side}-hand`}
      className={`landing-hand landing-hand--${side}`}
    />
  );
}
