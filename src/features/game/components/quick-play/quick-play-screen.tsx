import { Fragment, useEffect, useRef, useState, type MouseEvent } from "react";
import type { ControllerError, ControllerPhase } from "@/features/game/controllers/use-game-controller";
import { useRoundPresentation, type CountdownBeat, type PresentationStage } from "@/features/game/hooks/use-round-presentation";
import type { GameMode, Match, MatchScore, Move, Round, RoundResult } from "@/features/game/types/domain";
import { BattleEffect } from "../battle/battle-effect";
import { BattleHand } from "../battle/battle-hand";
import { LandingBackground } from "../landing/landing-background";
import { MoveSelection } from "../move-selection";
import { recordRound, summarizeSession, type SessionEntry } from "./session-stats";
import { SessionSummary } from "./session-summary";

const moveLabels: Record<Move, string> = { rock: "Rock", paper: "Paper", scissors: "Scissors" };
const resultLabels: Record<RoundResult, string> = { win: "WIN", lose: "LOSE", draw: "DRAW" };
const announcementLeads: Record<RoundResult, string> = { win: "You win.", lose: "You lose.", draw: "Draw." };

/** OP-QP-11: "You win. You played Rock; the computer played Scissors." — every value is read from the round. */
export function resultAnnouncement(round: Round) {
  return `${announcementLeads[round.result]} You played ${moveLabels[round.playerMove]}; the computer played ${moveLabels[round.computerMove]}.`;
}

const modeLabels: Record<GameMode, string> = { single: "Single Round", best_of_3: "Best of 3", best_of_5: "Best of 5", endless: "Endless" };
const difficultyLabels: Record<string, string> = { easy: "Easy", normal: "Normal", hard: "Hard" };
type MatchOutcome = "win" | "lose" | "tie";
const matchLabels: Record<MatchOutcome, string> = { win: "MATCH WON", lose: "MATCH LOST", tie: "MATCH TIED" };
const matchLeads: Record<MatchOutcome, string> = { win: "You win the match", lose: "The computer wins the match", tie: "The match is tied" };

/** Match-level outcome, read from the Engine's `match.winner` (never recomputed here). */
function matchOutcome(match: Match): MatchOutcome {
  return match.winner === "player" ? "win" : match.winner === "computer" ? "lose" : "tie";
}

function finalScore(score: MatchScore) {
  return `${score.playerWins}–${score.computerWins}`;
}

/**
 * Multi-round match bar (Best of 3 / 5, Endless): format, the match score and the round progress. It shows the
 * presentation's settled score, so a round's points appear with its result (T_result), never before.
 */
function MatchBar({ match, score, round }: { match: Match; score: MatchScore; round: number }) {
  const target = match.targetWins;
  return (
    <section className="quick-play-match" aria-label="Match score" data-testid="match-bar">
      <p className="quick-play-match__format" data-testid="match-format">
        {modeLabels[match.mode]} · {difficultyLabels[match.difficulty ?? ""] ?? ""}
      </p>
      <p className="quick-play-match__score" data-testid="match-score" data-player={score.playerWins} data-computer={score.computerWins}>
        <span className="quick-play-match__side quick-play-match__side--player">You</span>
        <span className="quick-play-match__points">
          {score.playerWins}
          <span aria-hidden="true"> – </span>
          <span className="sr-only"> to </span>
          {score.computerWins}
        </span>
        <span className="quick-play-match__side quick-play-match__side--computer">Computer</span>
      </p>
      <p className="quick-play-match__progress" data-testid="match-progress">
        Round {round}
        {target !== null && ` · First to ${target} wins`}
        {` · Draws ${score.draws}`}
      </p>
    </section>
  );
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
  /** Multi-round: Next round (presentation only; installs the double-tap guard, no Controller action). */
  onNextRound?: ButtonHandler;
  /** Endless: End game → existing Controller `completeEndless()` (S1.1 §8.5). */
  onEndGame?: ButtonHandler;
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
 * S1 Choose Move → S2 – S4 presentation (3.0 s anticipation, reveal, 2,500 ms effect) → Result at 5.5 s with
 * PLAY AGAIN and Back to Home usable at once (PO change: no Result Hold delay), shown with no time limit.
 * Presentation only: the result is the Engine's `round.result`, and no timer ever calls a Controller action or
 * navigates (RH-04, RH-05).
 */
export function QuickPlayScreen({ match, latestRound, phase, error, onMove, onRetry, onPlayAgain, onBackHome, onLeaveBeforeMove, onNextRound, onEndGame }: QuickPlayScreenProps) {
  const presentation = useRoundPresentation({ latestRound, score: match.score, status: match.status });
  const { presenting, stage, beat, resultShown, actionsAvailable, visibleScore, visibleStatus } = presentation;
  // The primary action of the result view: PLAY AGAIN, or Next round while a multi-round match is in progress.
  const playAgainRef = useRef<HTMLButtonElement>(null);
  const movesRef = useRef<HTMLDivElement>(null);

  // Best of 3 / 5 and Endless reuse this view (S1.1 §8.3 – §8.5). Match rules stay in the Engine: the view reads
  // the settled match status, score and winner, and only decides what to show.
  const multiRound = match.mode !== "single";
  const matchOver = visibleStatus === "completed";
  // Multi-round: after a round's result the player presses Next round to return to Choose Move. That is
  // presentation state only (the next round starts when a move is submitted), keyed by the acknowledged Round.id.
  const [acknowledgedRoundId, setAcknowledgedRoundId] = useState<string | null>(null);
  const acknowledged = latestRound !== null && acknowledgedRoundId === latestRound.id && !matchOver;
  const showingResult = resultShown && !acknowledged;

  // Closed fists until the reveal at 3.0 s; both hands then switch in the same render and stay revealed.
  const revealedRound = (presenting && stage === "battle") || showingResult ? latestRound : null;
  const choosing = latestRound === null || acknowledged;
  // From the reveal on, the hands keep the battle-stage classes through the Result Hold: their reveal animation is
  // never removed or restarted when the result appears, it simply stays on its final frame (no jump at T_result).
  const handStage: PresentationStage = showingResult ? "battle" : stage;
  // The round in play (or just shown): the settled number of rounds + 1 while choosing / presenting.
  const settledRounds = visibleScore.playerWins + visibleScore.computerWins + visibleScore.draws;
  const roundNumber = showingResult && latestRound ? latestRound.roundNumber : settledRounds + 1;
  // Multi-round match end (Best of N reached, or Endless ended): the match result replaces the round result.
  const showMatchResult = multiRound && matchOver && showingResult;
  const outcome = matchOutcome(match);

  // Session statistics: this view stays mounted through PLAY AGAIN and unmounts on Back to Home (and is new after a
  // reload), so React state here is exactly one session. A round is recorded when its result is shown (T_result),
  // never earlier, so the badges and totals do not reveal the result before the presentation does. It is recorded
  // during this render (React's derived-state pattern), so the statistics update in the same frame as the result,
  // and keyed by Round.id, so re-renders, Strict Mode and timers can never count a round twice.
  const [session, setSession] = useState<SessionEntry[]>([]);
  if (resultShown && latestRound) {
    const recorded = recordRound(session, latestRound.id, latestRound.result);
    if (recorded !== session) setSession(recorded);
  }
  const sessionSummary = summarizeSession(session);

  // FC-01: from T_result the move controls are hidden (inert) in place. Focus left on one of them is released to
  // the document body, so it never stays on a control that can no longer be used.
  useEffect(() => {
    if (!showingResult) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && movesRef.current?.contains(focused)) focused.blur();
  }, [showingResult]);

  // FC-03 / FC-04: when the actions appear (with the result, at T_result), PLAY AGAIN takes focus if focus was lost
  // (body, none, or a removed element) or is still on a move control. The move just played keeps focus on its own,
  // now disabled, button: browsers differ in whether they release focus from a disabled control (and blur() on a
  // disabled control can be a no-op), so that case is handled here explicitly instead. A focus the player placed
  // anywhere else is kept. Runs only once the actions exist, never during anticipation or reveal.
  // Multi-round: also when the match ends from the result view (End game), which replaces the actions.
  const actionsKey = actionsAvailable && showingResult ? `${latestRound?.id}:${matchOver}` : null;
  useEffect(() => {
    if (!actionsKey) return;
    const focused = document.activeElement;
    const onMoveControl = focused !== null && movesRef.current?.contains(focused) === true;
    if (!focused || focused === document.body || !focused.isConnected || onMoveControl) playAgainRef.current?.focus();
  }, [actionsKey]);

  // When Choose Move appears (PLAY NOW or PLAY AGAIN) and focus was lost with the previous view, the first move
  // control takes focus so a keyboard player can continue; a deliberately placed focus is kept.
  useEffect(() => {
    if (!choosing) return;
    const focused = document.activeElement;
    if (!focused || focused === document.body || !focused.isConnected) {
      movesRef.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
    }
  }, [choosing, match.id, acknowledgedRoundId]);

  const handleNextRound = (event: MouseEvent<HTMLButtonElement>) => {
    if (!latestRound || matchOver) return;
    onNextRound?.(event);
    setAcknowledgedRoundId(latestRound.id);
  };
  // Back to Home in the top bar: before the first move (Single Round, unchanged) or, in a multi-round match in
  // progress, whenever no round is being presented. End game (Endless) once a round has been completed.
  const inProgress = match.status === "in_progress";
  const showBarHome = multiRound ? inProgress && !presenting : choosing;
  const showEndGame = match.mode === "endless" && inProgress && !presenting && match.rounds.length > 0;
  const announcement =
    showingResult && latestRound
      ? `${resultAnnouncement(latestRound)}${showMatchResult ? ` ${matchLeads[outcome]}, ${finalScore(visibleScore)}.` : ""}`
      : showMatchResult
        ? `${matchLeads[outcome]}, ${finalScore(visibleScore)}.`
        : "";

  return (
    <div className="quick-play-root" data-testid="quick-play" data-mode={match.mode} data-difficulty={match.difficulty ?? undefined} data-stage={showingResult ? (actionsAvailable ? "result" : "result-hold") : choosing ? "choose" : stage} data-match={multiRound ? (matchOver ? "over" : "in-progress") : undefined}>
      <LandingBackground />
      <main className="quick-play">
        <h1 className="sr-only">Rock, Paper, Scissors</h1>

        <div className="quick-play__bar">
          {/* The Back to Home slot keeps its height when the button is not shown, so nothing below it moves. */}
          <div className="quick-play__bar-home">
            {showBarHome && (
              <button type="button" className="secondary-button quick-play__home" onClick={onLeaveBeforeMove}>
                Back to Home
              </button>
            )}
            {showEndGame && choosing && (
              <button type="button" className="secondary-button quick-play__home" onClick={onEndGame}>
                End game
              </button>
            )}
          </div>
        </div>

        {/* The session strip sits directly above the gameplay panel, centred, never over it. */}
        <div className="quick-play__board">
          <SessionSummary summary={sessionSummary} />
        <section className="quick-play__panel" aria-label={multiRound ? modeLabels[match.mode] : "Quick Play"}>
          {multiRound && <MatchBar match={match} score={visibleScore} round={roundNumber} />}
          {/* The two hands are the focus of the view; VS / the battle effect sit over the gap between them. */}
          <div className="quick-play__stage" aria-hidden="true" data-testid="battle-stage">
            <div className="quick-play__names">
              <span className="quick-play__name quick-play__name--player">You</span>
              <span className="quick-play__name quick-play__name--computer">Computer</span>
            </div>
            <div className="quick-play__arena">
              <div className="quick-play__side quick-play__side--player">
                <BattleHand side="player" move={revealedRound?.playerMove ?? null} stage={handStage} />
              </div>
              <div className="quick-play__side quick-play__side--computer">
                <BattleHand side="computer" move={revealedRound?.computerMove ?? null} stage={handStage} />
              </div>
              <div className="battle-center">
                <StageCentre stage={stage} beat={beat} round={revealedRound} settled={showingResult} />
              </div>
            </div>
          </div>

          {/* One fixed zone below the arena. The play layer and the result layer are stacked in the same grid cell, so
              the zone is always as tall as the taller layer and the panel keeps one size through every state. Both
              layers stay mounted; only their visibility changes (no unmount / mount, no layout shift). */}
          <div className="quick-play__zone">
            <div
              className="quick-play__layer quick-play__moves"
              ref={movesRef}
              data-active={showingResult ? undefined : "true"}
              aria-hidden={showingResult || undefined}
              inert={showingResult}
            >
              <p className="quick-play__hint" data-visible={choosing ? "true" : undefined}>
                Choose Rock, Paper, or Scissors to play.
              </p>
              {/* Disabled from T0; hidden in place (inert) when the result takes the zone at T_result (UI-08). */}
              <MoveSelection disabled={presenting || showingResult || matchOver || phase === "resolving" || phase === "error"} onSelect={onMove} />
            </div>

            <div
              className="quick-play__layer quick-play-result"
              data-testid="quick-play-result"
              data-active={showingResult ? "true" : undefined}
              data-result={showingResult && latestRound ? latestRound.result : undefined}
              data-match-result={showMatchResult ? outcome : undefined}
            >
              {/* Reserved slots: label, moves line and actions keep their space before they are filled. A multi-round
                  match end shows the match result (from the Engine's winner) instead of the last round's result. */}
              <div className="quick-play-result__slot quick-play-result__slot--label">
                {showMatchResult ? (
                  <h2 className={`quick-play-result__label quick-play-result__label--match quick-play-result__label--${outcome === "tie" ? "draw" : outcome}`}>
                    {matchLabels[outcome]}
                  </h2>
                ) : (
                  showingResult &&
                  latestRound && (
                    <h2 className={`quick-play-result__label quick-play-result__label--${latestRound.result}`}>{resultLabels[latestRound.result]}</h2>
                  )
                )}
              </div>
              <p className="quick-play-result__moves">
                {showMatchResult
                  ? `Final score ${finalScore(visibleScore)} · ${settledRounds} ${settledRounds === 1 ? "round" : "rounds"}`
                  : showingResult && latestRound && `You: ${moveLabels[latestRound.playerMove]} · Computer: ${moveLabels[latestRound.computerMove]}`}
              </p>
              {/* Rendered with the result at T_result; the space is reserved before, so nothing shifts. */}
              <div className="quick-play-result__actions" data-testid="quick-play-actions">
                {/* Keyed groups: when the match ends from here (End game), the buttons are replaced, never reused, so a
                    focused End game is not silently turned into Back to Home (focus then goes to PLAY AGAIN). */}
                {actionsAvailable && showingResult && (multiRound && !matchOver ? (
                  <Fragment key="round">
                    <button ref={playAgainRef} type="button" className="primary-button quick-play__action" onClick={handleNextRound}>
                      Next round
                    </button>
                    {showEndGame && (
                      <button type="button" className="secondary-button quick-play__action" onClick={onEndGame}>
                        End game
                      </button>
                    )}
                  </Fragment>
                ) : (
                  <Fragment key="match">
                    <button ref={playAgainRef} type="button" className="primary-button quick-play__action" onClick={onPlayAgain}>
                      Play again
                    </button>
                    <button type="button" className="secondary-button quick-play__action" onClick={onBackHome}>
                      Back to Home
                    </button>
                  </Fragment>
                ))}
              </div>
            </div>
          </div>

          {/* AN-01 / AN-02: the only live region of the Quick Play view. Empty until T_result; the result is then
              written into it once. Keyed by match, so PLAY AGAIN starts with an empty region. */}
          <p key={match.id} role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="quick-play-announcement">
            {announcement}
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
        </div>
      </main>
    </div>
  );
}
