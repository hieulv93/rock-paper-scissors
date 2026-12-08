import type { Move } from "@/features/game/types/domain";
import type { PresentationStage } from "@/features/game/hooks/use-round-presentation";

type Side = "player" | "computer";

/**
 * RPS-011 §4.1: the six PO-approved gestures, copied byte-identically into public/images/rps-011/.
 * Rock doubles as the closed fist. Only the A-04 Computer Rock is mirrored in CSS to face the centre;
 * the other Computer gestures already carry the approved mirror transform.
 */
const gestures: Record<Side, Record<Move, { src: string; mirror: boolean }>> = {
  player: {
    rock: { src: "/images/rps-011/player-rock-blue.svg", mirror: false },
    paper: { src: "/images/rps-011/player-paper-blue.svg", mirror: false },
    scissors: { src: "/images/rps-011/A-03-player-scissors-blue.svg", mirror: false },
  },
  computer: {
    rock: { src: "/images/rps-011/A-04-computer-rock-red.svg", mirror: true },
    paper: { src: "/images/rps-011/computer-paper-red.svg", mirror: false },
    scissors: { src: "/images/rps-011/computer-scissors-red.svg", mirror: false },
  },
};

const moves: Move[] = ["rock", "paper", "scissors"];

// Movement only under motion-safe: (§9); the reduced-motion and unknown-preference fallback is static.
const motionByStage: Record<PresentationStage, string> = {
  idle: "",
  ready: "motion-safe:animate-rps-hand-ready",
  rhythm: "motion-safe:animate-rps-hand-pump",
  battle: "motion-safe:animate-rps-hand-reveal",
};

/**
 * One decorative hand (§4, §8: hidden from screen readers). `move` null shows the closed fist.
 * All three gestures are mounted (already loaded) so both hands switch in the same frame at the reveal.
 */
export function BattleHand({ side, move, stage }: { side: Side; move: Move | null; stage: PresentationStage }) {
  const pose: Move = move ?? "rock";
  const flash = stage === "battle" && move === "rock";
  return (
    <div
      aria-hidden="true"
      data-testid={`battle-hand-${side}`}
      data-pose={move ?? "fist"}
      data-flash={flash ? "true" : undefined}
      className={`battle-hand battle-hand--${side} ${motionByStage[stage]}`}
    >
      {flash && <span data-testid={`battle-flash-${side}`} className="battle-hand__flash motion-safe:animate-rps-flash" />}
      {moves.map((gesture) => {
        const { src, mirror } = gestures[side][gesture];
        return (
          // Plain <img>, as on Landing: static SVG artwork served byte-identically.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={gesture}
            src={src}
            alt=""
            width={512}
            height={512}
            draggable={false}
            loading="eager"
            decoding="sync"
            data-gesture={gesture}
            hidden={gesture !== pose}
            className={`battle-hand__img${mirror ? " -scale-x-100" : ""}`}
          />
        );
      })}
    </div>
  );
}
