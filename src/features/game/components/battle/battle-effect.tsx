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
   * RPS-011 V2.0 RH-02: after the 700 ms battle stage the effect stays on screen in its final state, static,
   * for the whole result view. While false it plays once (burst under motion-safe, short fade under reduced
   * motion, D-8).
   */
  settled?: boolean;
}

/** Decorative move-pair effect, hidden from screen readers. */
export function BattleEffect({ playerMove, computerMove, settled = false }: BattleEffectProps) {
  const kind = battleEffectFor(playerMove, computerMove);
  const motion = settled ? "" : " motion-safe:animate-rps-effect-burst motion-reduce:animate-rps-effect-fade";
  return (
    <span
      aria-hidden="true"
      data-testid="battle-effect"
      data-effect={kind}
      data-settled={settled ? "true" : undefined}
      className={`battle-effect battle-effect--${kind}${motion}`}
    >
      <span className="battle-effect__shape" />
      <span className="battle-effect__label">{effectLabels[kind]}</span>
    </span>
  );
}
