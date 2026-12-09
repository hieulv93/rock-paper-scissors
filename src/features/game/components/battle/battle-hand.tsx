import type { Move } from "@/features/game/types/domain";
import type { PresentationStage } from "@/features/game/hooks/use-round-presentation";

type Side = "player" | "computer";

/**
 * Quick Play hand gestures (PO visual feedback: redesigned comic hands without faces, so the move reads at a
 * glance; pending PO review). Player hands are blue and point right; Computer hands are red and are drawn
 * mirrored in the SVG, pointing left, so no CSS mirroring is needed. Rock doubles as the closed fist.
 * The approved RPS-011 originals in public/images/rps-011/ are kept unchanged.
 */
const gestures: Record<Side, Record<Move, { src: string; mirror: boolean }>> = {
  player: {
    rock: { src: "/images/quick-play/hands/player-rock.svg", mirror: false },
    paper: { src: "/images/quick-play/hands/player-paper.svg", mirror: false },
    scissors: { src: "/images/quick-play/hands/player-scissors.svg", mirror: false },
  },
  computer: {
    rock: { src: "/images/quick-play/hands/computer-rock.svg", mirror: false },
    paper: { src: "/images/quick-play/hands/computer-paper.svg", mirror: false },
    scissors: { src: "/images/quick-play/hands/computer-scissors.svg", mirror: false },
  },
};

const moves: Move[] = ["rock", "paper", "scissors"];

// Movement only under motion-safe: (RPS-011 §9, D-8); the reduced-motion and unknown-preference fallback is static.
const motionByStage: Record<PresentationStage, string> = {
  idle: "",
  ready: "motion-safe:animate-rps-hand-ready",
  rhythm: "motion-safe:animate-rps-hand-pump",
  battle: "motion-safe:animate-rps-hand-reveal",
};

interface BattleHandProps {
  side: Side;
  /** The revealed move, or null for the closed fist. */
  move: Move | null;
  stage: PresentationStage;
}

/**
 * One decorative hand (hidden from screen readers). `move` null shows the closed fist. All three gestures are
 * mounted (already loaded) so both hands switch in the same frame at the reveal. A revealed Rock keeps its gold
 * halo so it is not confused with the fist: the halo bursts in the battle stage and then stays static, so the
 * revealed gestures remain unchanged through the Result Hold (RPS-011 V2.0 RH-02).
 */
export function BattleHand({ side, move, stage }: BattleHandProps) {
  const pose: Move = move ?? "rock";
  const flash = move === "rock";
  return (
    <div
      aria-hidden="true"
      data-testid={`battle-hand-${side}`}
      data-pose={move ?? "fist"}
      data-flash={flash ? "true" : undefined}
      className={`battle-hand battle-hand--${side} ${motionByStage[stage]}`}
    >
      {flash && (
        <span
          data-testid={`battle-flash-${side}`}
          className={`battle-hand__flash${stage === "battle" ? " motion-safe:animate-rps-flash" : ""}`}
        />
      )}
      {moves.map((gesture) => {
        const { src, mirror } = gestures[side][gesture];
        return (
          // Plain <img>, as in RPS-011: static SVG artwork served byte-identically.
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
