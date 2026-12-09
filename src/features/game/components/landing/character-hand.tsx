import { computerHandWebP, landingAssets, playerHandWebP } from "./landing-assets";
import { ResponsiveWebPArtDirectedImage } from "./responsive-webp-image";

/** Decorative Player (blue scissors, A-03) and Computer (red rock, A-04) characters (RPS-010 E5, E6). */
export function CharacterHand({ side }: { side: "player" | "computer" }) {
  const art =
    side === "player"
      ? { desktop: landingAssets.playerHandDesktop, portrait: landingAssets.playerHandMobile, variants: playerHandWebP }
      : { desktop: landingAssets.computerHandDesktop, portrait: landingAssets.computerHandMobile, variants: computerHandWebP };

  // RPS-017. SVG rollback: <ArtDirectedImage desktop={art.desktop} portrait={art.portrait} ... /> from
  // "./art-directed-image", with the same alt / eager / testId / className props.
  return (
    <ResponsiveWebPArtDirectedImage
      {...art}
      alt=""
      eager
      testId={`${side}-hand`}
      className={`landing-hand landing-hand--${side}`}
    />
  );
}
