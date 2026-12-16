import { homepageV3 } from "./landing-assets";
import { ArtDirectedImage } from "./art-directed-image";

/** Decorative Player (blue scissors) and Computer (red rock) characters, each with its desktop and portrait drawing. */
export function CharacterHand({ side }: { side: "player" | "computer" }) {
  return <ArtDirectedImage {...homepageV3[side]} alt="" eager testId={`${side}-hand`} className={`landing-hand landing-hand--${side}`} />;
}
