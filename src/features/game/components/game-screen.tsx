"use client";
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useGameController, type GameSetup } from "@/features/game/controllers/use-game-controller";
import type { Difficulty, GameMode } from "@/features/game/types/domain";
import { GameActions } from "./game-actions";
import { GameHeader } from "./game-header";
import { LandingBackground } from "./landing/landing-background";
import { LandingScreen } from "./landing/landing-screen";
import { MatchResult } from "./match-result";
import { MatchSetup } from "./match-setup";
import { MoveSelection } from "./move-selection";
import { PlayArea } from "./play-area";
import { QuickPlayScreen } from "./quick-play/quick-play-screen";
import { RoundFeedback } from "./round-feedback";
import { Scoreboard } from "./scoreboard";
// RPS-010 FR-02 / FR-03: approved defaults (OP-01), supplied through the existing hook parameter. A constant, not state.
const DEFAULT_SETUP: { mode: GameMode; difficulty: Difficulty } = { mode: "single", difficulty: "normal" };

// Help is an overlay on Landing, not a view (OP-03).
type EntryView = "landing" | "options";

/**
 * PLAY NOW double-tap guard. PLAY NOW renders the gameplay view in the same frame, so the second tap of a
 * double-tap / double-click lands on whatever gameplay control is now under the pointer (at 390 × 844, Play
 * Paper) and plays an unintended move. Within one double-click interval after PLAY NOW, the next pointer click is
 * swallowed in the capture phase on window, before React's root listener sees it, if it lands where PLAY NOW was
 * (its box plus a finger-drift margin). The guard then releases: clicks elsewhere, keyboard activation and all
 * later input are unaffected.
 * A time window is used because a tap's click count (event.detail) is not reliable on iOS Safari.
 * RPS-011 V2.0 (RH-08, QP-AC-15) uses the same guard for the Quick Play PLAY AGAIN and Back to Home controls,
 * which also replace the view in the same frame.
 */
export const PLAY_NOW_INPUT_GUARD_MS = 500;
const PLAY_NOW_TAP_SLOP_PX = 24;

/** Installs the guard; returns a function that removes it (called on expiry, on a new guard and on unmount). */
function guardPlayNowTransition(playNowBox: DOMRect): () => void {
  const until = performance.now() + PLAY_NOW_INPUT_GUARD_MS;
  const swallow = (event: MouseEvent) => {
    if (performance.now() >= until) {
      release();
      return;
    }
    // Keyboard activation (detail 0) is deliberate and never part of a double-tap; only pointer clicks are held.
    if (event.detail === 0) return;
    // A double-tap adds exactly one click: only the first pointer click after PLAY NOW is examined.
    release();
    const onPlayNow =
      event.clientX >= playNowBox.left - PLAY_NOW_TAP_SLOP_PX &&
      event.clientX <= playNowBox.right + PLAY_NOW_TAP_SLOP_PX &&
      event.clientY >= playNowBox.top - PLAY_NOW_TAP_SLOP_PX &&
      event.clientY <= playNowBox.bottom + PLAY_NOW_TAP_SLOP_PX;
    if (!onPlayNow) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const timer = window.setTimeout(() => release(), PLAY_NOW_INPUT_GUARD_MS);
  function release() {
    window.clearTimeout(timer);
    window.removeEventListener("click", swallow, true);
  }
  window.addEventListener("click", swallow, true);
  return release;
}

export function GameScreen() { const [entryView, setEntryView] = useState<EntryView>("landing"); const [helpOpen, setHelpOpen] = useState(false); const game = useGameController(DEFAULT_SETUP); const playNowSetup = useRef<GameSetup | null>(null);
// PLAY NOW double-tap guard (see guardPlayNowTransition): removed when it expires or the screen unmounts.
const releasePlayNowGuard = useRef<(() => void) | null>(null);
useEffect(() => () => releasePlayNowGuard.current?.(), []);
// RPS-010 FR-04 (§4.6): latest selection, default fallback, then start. Ignores a repeated activation once a match exists (R-12).
// playNowSetup also ignores a second activation handled by the same render (stale closure); every controller update
// returns a new setup object, so the guard releases itself on the next state change.
const handlePlayNow = (event: ReactMouseEvent<HTMLButtonElement>) => {
  if (game.phase !== "setup" || playNowSetup.current === game.setup) return;
  playNowSetup.current = game.setup;
  releasePlayNowGuard.current?.();
  releasePlayNowGuard.current = guardPlayNowTransition(event.currentTarget.getBoundingClientRect());
  game.setSetup({
    mode: game.setup.mode ?? DEFAULT_SETUP.mode,
    difficulty: game.setup.difficulty ?? DEFAULT_SETUP.difficulty,
  });
  game.startMatch();
};
// RPS-010 FR-31: every return path clears the match (setup is retained) and shows Landing.
// AI Session Memory is kept: navigation never clears it (only the internal controller resetSession() does).
const returnHome = () => {
  game.returnToSetup();
  setEntryView("landing");
  setHelpOpen(false);
};
// RPS-011 V2.0 Quick Play actions. Each runs at most once per match (RH-08, BH-05) and installs the double-tap
// guard, because the next view renders in the same frame under the pointer.
const handledQuickPlayAction = useRef<string | null>(null);
const runQuickPlayAction = (event: ReactMouseEvent<HTMLButtonElement>, action: () => void) => {
  const matchId = game.match?.id ?? null;
  if (matchId === null || handledQuickPlayAction.current === matchId) return;
  handledQuickPlayAction.current = matchId;
  releasePlayNowGuard.current?.();
  releasePlayNowGuard.current = guardPlayNowTransition(event.currentTarget.getBoundingClientRect());
  action();
};
// S6 PLAY AGAIN: the existing Controller replay() (new Single Round match, same setup).
const handleQuickPlayAgain = (event: ReactMouseEvent<HTMLButtonElement>) => runQuickPlayAction(event, () => game.replay());
// S6 Back to Home: the match has ended, so the existing returnToSetup() is valid (FR-31).
const handleQuickPlayHome = (event: ReactMouseEvent<HTMLButtonElement>) => runQuickPlayAction(event, returnHome);
// S1 Back to Home (OP-QP-03, §4.1): returnToSetup() is rejected while the match is in progress, so the existing
// abandon() runs first. Both run synchronously in this handler; React applies the final snapshot in one render,
// so the abandoned result is never shown. Ignored once a move has been submitted (BH-05).
const handleQuickPlayLeave = (event: ReactMouseEvent<HTMLButtonElement>) => {
  if (game.latestRound !== null || game.match?.status !== "in_progress") return;
  runQuickPlayAction(event, () => {
    game.abandon();
    returnHome();
  });
};
const changeSetup = (change: Partial<{ mode: GameMode; difficulty: Difficulty }>) => game.setSetup({ ...game.setup, ...change }); if (game.phase === "setup" && entryView === "landing") return (
  <LandingScreen
    onPlayNow={handlePlayNow}
    onOpenOptions={() => {
      setHelpOpen(false);
      setEntryView("options");
    }}
    onOpenHelp={() => setHelpOpen(true)}
    onCloseHelp={() => setHelpOpen(false)}
    helpOpen={helpOpen}
  />
); if (game.phase === "setup") return <div className="options-root"><LandingBackground /><main className="options-shell"><MatchSetup mode={game.setup.mode} difficulty={game.setup.difficulty} onModeChange={(mode) => {
  changeSetup({ mode });
}}
onDifficultyChange={(difficulty) => {
  changeSetup({ difficulty });
}} onStart={game.startMatch} onBackHome={() => setEntryView("landing")} /></main></div>; if (!game.match) return <main className="game-shell"><section className="game-card mx-auto max-w-xl p-6" role="alert"><h1 className="text-xl font-bold">Unable to start the match</h1><p className="mt-2 text-slate-600">{game.error?.message ?? "Please return to setup and try again."}</p><div className="mt-5"><GameActions phase={game.phase} match={null} onEnd={game.completeEndless} onAbandon={game.abandon} onRetry={game.retry} onReplay={game.replay} onReturnToSetup={returnHome} /></div></section></main>;
// RPS-011 V2.0 Quick Play: Single Round matches, whatever path started them (OP-QP-01 / OP-QP-02).
// Best of 3 / 5 and Endless keep the existing gameplay view below, unchanged.
if (game.match.mode === "single") return (
  <QuickPlayScreen
    match={game.match}
    latestRound={game.latestRound}
    phase={game.phase}
    error={game.error}
    onMove={game.submitMove}
    onRetry={game.retry}
    onPlayAgain={handleQuickPlayAgain}
    onBackHome={handleQuickPlayHome}
    onLeaveBeforeMove={handleQuickPlayLeave}
  />
); const terminal = game.match.status === "completed" || game.match.status === "abandoned"; return <main className="game-shell"><section className="game-card mx-auto w-full max-w-3xl p-5 sm:p-8"><GameHeader mode={game.match.mode} difficulty={game.match.difficulty!} status={game.match.status} /><div className="mt-6 grid gap-5">{terminal ? (
  <MatchResult match={game.match} />
) : (
  <>
    <Scoreboard score={game.match.score} />
    <PlayArea round={game.latestRound} />
    <RoundFeedback round={game.latestRound} />
    <MoveSelection
      disabled={game.phase === "resolving" || game.phase === "error"}
      onSelect={game.submitMove}
    />
  </>
)}{game.error && <section role="alert" className="rounded-xl border border-red-800 bg-red-50 p-4"><h2 className="font-semibold text-slate-950">That move could not be completed</h2><p className="mt-1 text-sm text-slate-700">{game.error.message}</p></section>}<GameActions phase={game.phase} match={game.match} onEnd={game.completeEndless} onAbandon={game.abandon} onRetry={game.retry} onReplay={game.replay} onReturnToSetup={returnHome} /></div></section></main>; }
