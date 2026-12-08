import type { Round } from "@/features/game/types/domain";
import type { CountdownBeat, PresentationStage } from "@/features/game/hooks/use-round-presentation";
import { BattleEffect } from "./battle/battle-effect";
import { BattleHand } from "./battle/battle-hand";

const labels = { rock: "Rock", paper: "Paper", scissors: "Scissors" };

interface PlayAreaProps {
  /** Last settled round: drives the move labels and the resting hands (§18 A-2). */
  round: Round | null;
  /** RPS-011 presentation, when a resolved round is being presented. */
  stage?: PresentationStage;
  beat?: CountdownBeat | null;
  presentedRound?: Round | null;
}

/** Decorative 3-2-1 / Ready indicator, battle effect or "vs" between the hands (§8: aria-hidden). */
function StageIndicator({ stage, beat, round }: { stage: PresentationStage; beat: CountdownBeat | null; round: Round | null }) {
  if (stage === "battle" && round) return <BattleEffect playerMove={round.playerMove} computerMove={round.computerMove} />;
  if (stage === "ready" || stage === "rhythm") {
    return (
      <span aria-hidden="true" data-testid="countdown" data-stage={stage} key={beat ?? "ready"} className="battle-countdown motion-safe:animate-rps-beat">
        {beat ?? "Ready"}
      </span>
    );
  }
  return <span aria-hidden="true" className="text-lg font-bold text-slate-400">vs</span>;
}

export function PlayArea({ round, stage = "idle", beat = null, presentedRound = null }: PlayAreaProps) {
  const presenting = stage !== "idle" && presentedRound !== null;
  const revealed = presenting && stage === "battle";
  // Closed fists until the reveal (§4.2); both hands then switch in the same render (§4.3).
  const handRound = presenting ? (revealed ? presentedRound : null) : round;
  const labelRound = revealed ? presentedRound : round;
  return (
    // RPS-012 D-01 / D-02: `battle-area` is a size container; `battle-stage` keeps You | centre | Computer side by side
    // and stacks them when the area is too narrow for its content (320 px, or enlarged text). See globals.css.
    <section aria-label="Moves played" data-stage={stage} className="battle-area rounded-2xl border border-slate-200 p-4 text-center sm:p-6">
      <div className="battle-stage">
        <div className="flex min-w-0 flex-col items-center">
          <p className="text-sm font-medium text-slate-600">You</p>
          <BattleHand side="player" move={handRound?.playerMove ?? null} stage={stage} />
          <p className="mt-1 text-xl font-bold text-slate-950">{labelRound ? labels[labelRound.playerMove] : "Ready"}</p>
        </div>
        <div className="battle-center">
          <StageIndicator stage={stage} beat={beat} round={presentedRound} />
        </div>
        <div className="flex min-w-0 flex-col items-center">
          <p className="text-sm font-medium text-slate-600">Computer</p>
          <BattleHand side="computer" move={handRound?.computerMove ?? null} stage={stage} />
          <p className="mt-1 text-xl font-bold text-slate-950">{labelRound ? labels[labelRound.computerMove] : "Ready"}</p>
        </div>
      </div>
    </section>
  );
}
