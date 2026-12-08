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

/**
 * Decorative move-pair effect shown for the battle stage (3.0 s – 3.7 s). Hidden from screen readers (§8).
 * Burst under motion-safe; a short fade under reduced motion (§9, D-8).
 */
export function BattleEffect({ playerMove, computerMove }: { playerMove: Move; computerMove: Move }) {
  const kind = battleEffectFor(playerMove, computerMove);
  return (
    <span aria-hidden="true" data-testid="battle-effect" data-effect={kind} className={`battle-effect battle-effect--${kind} motion-safe:animate-rps-effect-burst motion-reduce:animate-rps-effect-fade`}>
      <span className="battle-effect__shape" />
      <span className="battle-effect__label">{effectLabels[kind]}</span>
    </span>
  );
}
