import { useEffect, useRef, type MouseEvent } from "react";
import type { ControllerError, ControllerPhase } from "@/features/game/controllers/use-game-controller";
import { useRoundPresentation, type CountdownBeat, type PresentationStage } from "@/features/game/hooks/use-round-presentation";
import type { Match, Move, Round, RoundResult } from "@/features/game/types/domain";
import { BattleEffect } from "../battle/battle-effect";
import { BattleHand } from "../battle/battle-hand";
import { LandingBackground } from "../landing/landing-background";
import { MoveSelection } from "../move-selection";

const moveLabels: Record<Move, string> = { rock: "Rock", paper: "Paper", scissors: "Scissors" };
const resultLabels: Record<RoundResult, string> = { win: "WIN", lose: "LOSE", draw: "DRAW" };
const announcementLeads: Record<RoundResult, string> = { win: "You win.", lose: "You lose.", draw: "Draw." };

/** OP-QP-11: "You win. You played Rock; the computer played Scissors." — every value is read from the round. */
export function resultAnnouncement(round: Round) {
  return `${announcementLeads[round.result]} You played ${moveLabels[round.playerMove]}; the computer played ${moveLabels[round.computerMove]}.`;
}

type ButtonHandler = (event: MouseEvent<HTMLButtonElement>) => void;

interface QuickPlayScreenProps {
  match: Match;
  latestRound: Round | null;
  phase: ControllerPhase;
  error: ControllerError | null;
  onMove: (move: Move) => void;
  onRetry: () => void;
  /** S6: PLAY AGAIN → existing Controller `replay()`. */
  onPlayAgain: ButtonHandler;
  /** S6: Back to Home → existing `returnToSetup()` and the Landing entry view. */
  onBackHome: ButtonHandler;
  /** S1: Back to Home before a move → existing `abandon()` then `returnToSetup()` (OP-QP-03, §4.1). */
  onLeaveBeforeMove: ButtonHandler;
}

/** Decorative stage centre: VS, then the 3-2-1 beats, then the move-pair effect (kept static in the result view). */
function StageCentre({ stage, beat, round, settled }: { stage: PresentationStage; beat: CountdownBeat | null; round: Round | null; settled: boolean }) {
  if (round && (stage === "battle" || settled)) {
    return <BattleEffect playerMove={round.playerMove} computerMove={round.computerMove} settled={settled} />;
  }
  if (stage === "rhythm" && beat) {
    return (
      <span data-testid="countdown" data-stage={stage} key={beat} className="battle-countdown motion-safe:animate-rps-beat">
        {beat}
      </span>
    );
  }
  return (
    <span data-testid="countdown" data-stage={stage} className="battle-countdown">
      VS
    </span>
  );
}

/**
 * RPS-011 V2.0 Quick Play – Computer Mode (Single Round matches; OP-QP-01 / OP-QP-02).
 * S1 Choose Move → S2 – S4 presentation (3.0 s anticipation, reveal, 700 ms effect) → S5 Result Hold (2 s, no
 * actions) → S6 Result (no time limit). Presentation only: the result is the Engine's `round.result`, and no
 * timer ever calls a Controller action or navigates (RH-04, RH-05).
 */
export function QuickPlayScreen({ match, latestRound, phase, error, onMove, onRetry, onPlayAgain, onBackHome, onLeaveBeforeMove }: QuickPlayScreenProps) {
  const presentation = useRoundPresentation({ latestRound, score: match.score, status: match.status });
  const { presenting, stage, beat, resultShown, actionsAvailable } = presentation;
  const playAgainRef = useRef<HTMLButtonElement>(null);
  const movesRef = useRef<HTMLDivElement>(null);

  // Closed fists until the reveal at 3.0 s; both hands then switch in the same render and stay revealed.
  const revealedRound = (presenting && stage === "battle") || resultShown ? latestRound : null;
  const choosing = latestRound === null;

  // FC-02 / FC-03 / FC-04: nothing is focused during the Result Hold. When the actions appear, PLAY AGAIN takes
  // focus only if focus was lost (body, none, or a removed element); a deliberately placed focus is kept.
  useEffect(() => {
    if (!actionsAvailable) return;
    const focused = document.activeElement;
    if (!focused || focused === document.body || !focused.isConnected) playAgainRef.current?.focus();
  }, [actionsAvailable]);

  // When Choose Move appears (PLAY NOW or PLAY AGAIN) and focus was lost with the previous view, the first move
  // control takes focus so a keyboard player can continue; a deliberately placed focus is kept.
  useEffect(() => {
    if (!choosing) return;
    const focused = document.activeElement;
    if (!focused || focused === document.body || !focused.isConnected) {
      movesRef.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
    }
  }, [choosing, match.id]);

  return (
    <div className="quick-play-root" data-testid="quick-play" data-mode={match.mode} data-difficulty={match.difficulty ?? undefined} data-stage={resultShown ? (actionsAvailable ? "result" : "result-hold") : choosing ? "choose" : stage}>
      <LandingBackground />
      <main className="quick-play">
        <h1 className="sr-only">Rock, Paper, Scissors</h1>

        <div className="quick-play__bar">
          {choosing && (
            <button type="button" className="secondary-button quick-play__home" onClick={onLeaveBeforeMove}>
              Back to Home
            </button>
          )}
        </div>

        <section className="quick-play__panel" aria-label="Quick Play">
          <div className="quick-play__stage" aria-hidden="true" data-testid="battle-stage">
            <div className="quick-play__side quick-play__side--player">
              <span className="quick-play__name">You</span>
              <BattleHand side="player" move={revealedRound?.playerMove ?? null} stage={stage} />
            </div>
            <div className="battle-center">
              <StageCentre stage={stage} beat={beat} round={revealedRound} settled={resultShown} />
            </div>
            <div className="quick-play__side quick-play__side--computer">
              <span className="quick-play__name">Computer</span>
              <BattleHand side="computer" move={revealedRound?.computerMove ?? null} stage={stage} />
            </div>
          </div>

          {resultShown && latestRound ? (
            <div className="quick-play-result" data-testid="quick-play-result" data-result={latestRound.result}>
              <h2 className={`quick-play-result__label quick-play-result__label--${latestRound.result}`}>{resultLabels[latestRound.result]}</h2>
              <p className="quick-play-result__moves">
                You: {moveLabels[latestRound.playerMove]} · Computer: {moveLabels[latestRound.computerMove]}
              </p>
              {/* OP-QP-04: not rendered during the Result Hold; the space is reserved so nothing shifts. */}
              <div className="quick-play-result__actions" data-testid="quick-play-actions">
                {actionsAvailable && (
                  <>
                    <button ref={playAgainRef} type="button" className="primary-button quick-play__action" onClick={onPlayAgain}>
                      Play again
                    </button>
                    <button type="button" className="secondary-button quick-play__action" onClick={onBackHome}>
                      Back to Home
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="quick-play__moves" ref={movesRef}>
              <p className="quick-play__hint" hidden={!choosing}>
                Choose Rock, Paper, or Scissors to play.
              </p>
              {/* Disabled from T0 until the result replaces them at T_result (UI-08). */}
              <MoveSelection disabled={presenting || phase === "resolving" || phase === "error"} onSelect={onMove} />
            </div>
          )}

          {/* AN-01 / AN-02: the only live region of the Quick Play view. Empty until T_result; the result is then
              written into it once. Keyed by match, so PLAY AGAIN starts with an empty region. */}
          <p key={match.id} role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="quick-play-announcement">
            {resultShown && latestRound ? resultAnnouncement(latestRound) : ""}
          </p>

          {error && (
            <section role="alert" className="quick-play__error">
              <h2 className="font-semibold text-slate-950">That move could not be completed</h2>
              <p className="mt-1 text-sm text-slate-700">{error.message}</p>
              {phase === "error" && match.status === "in_progress" && (
                <button type="button" className="secondary-button mt-3" onClick={onRetry}>
                  Retry move
                </button>
              )}
            </section>
          )}
        </section>
      </main>
    </div>
  );
}
