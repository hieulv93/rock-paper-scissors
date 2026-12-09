import type { Move } from "@/features/game/types/domain";

export type BattleEffectKind = "crush" | "slash" | "wrap" | "clash";

const effectByPair: Record<string, BattleEffectKind> = {
  "rock+scissors": "crush",
  "paper+scissors": "slash",
  "paper+rock": "wrap",
};

const effectLabels: Record<BattleEffectKind, string> = { crush: "Crush", slash: "Slash", wrap: "Wrap", clash: "Clash" };

/**
 * RPS-011 §5: the effect is chosen by the unordered move pair only. It says nothing about
 * which side won; the Engine's `round.result` remains the sole result authority.
 */
export function battleEffectFor(first: Move, second: Move): BattleEffectKind {
  if (first === second) return "clash";
  return effectByPair[[first, second].sort().join("+")];
}

interface BattleEffectProps {
  playerMove: Move;
  computerMove: Move;
  /**
   * RPS-011 V2.0 RH-02: true once the result is shown (Result Hold and after). The effect element, its layers and
   * its animation classes are kept unchanged: the 2,500 ms animations (fill mode `both`) simply finish on their
   * last frame, which equals the static state, so nothing is removed, restarted or snapped at T_result.
   */
  settled?: boolean;
}

/**
 * Decorative comic impact between the two hands, hidden from screen readers: a white impact flash, rotating
 * impact rays, an outlined starburst coloured by the move pair and the comic word. Movement (burst, rays, flash)
 * runs only under motion-safe for the full 2,500 ms; under reduced motion a short fade only (D-8). The element is
 * mounted once at the reveal and stays mounted, with the same classes, through the Result Hold.
 */
export function BattleEffect({ playerMove, computerMove, settled = false }: BattleEffectProps) {
  const kind = battleEffectFor(playerMove, computerMove);
  return (
    <span
      aria-hidden="true"
      data-testid="battle-effect"
      data-effect={kind}
      data-settled={settled ? "true" : undefined}
      className={`battle-effect battle-effect--${kind} motion-safe:animate-rps-effect-burst motion-reduce:animate-rps-effect-fade`}
    >
      <span className="battle-effect__flash motion-safe:animate-rps-impact-flash" />
      <span className="battle-effect__rays motion-safe:animate-rps-rays" />
      <span className="battle-effect__burst-outline" />
      <span className="battle-effect__shape" />
      <span className="battle-effect__label">{effectLabels[kind]}!</span>
    </span>
  );
}
