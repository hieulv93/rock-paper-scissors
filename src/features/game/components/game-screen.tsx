"use client";
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useGameController, type GameSetup } from "@/features/game/controllers/use-game-controller";
import { useRoundPresentation } from "@/features/game/hooks/use-round-presentation";
import type { Difficulty, GameMode, MatchScore } from "@/features/game/types/domain";
import { actionErrorCopy, startErrorCopy, type FailedAction } from "./error-messages";
import { GameActions } from "./game-actions";
import { GameHeader } from "./game-header";
import { LandingScreen } from "./landing/landing-screen";
import { MatchResult } from "./match-result";
import { MatchSetup } from "./match-setup";
import { MoveSelection } from "./move-selection";
import { PlayArea } from "./play-area";
import { RoundFeedback } from "./round-feedback";
import { Scoreboard } from "./scoreboard";
// RPS-010 FR-02 / FR-03: approved defaults (OP-01), supplied through the existing hook parameter. A constant, not state.
const DEFAULT_SETUP: { mode: GameMode; difficulty: Difficulty } = { mode: "single", difficulty: "normal" };

// Help is an overlay on Landing, not a view (OP-03).
type EntryView = "landing" | "options";

const NO_SCORE: MatchScore = { playerWins: 0, computerWins: 0, draws: 0 };

/**
 * PLAY NOW double-tap guard. PLAY NOW renders the gameplay view in the same frame, so the second tap of a
 * double-tap / double-click lands on whatever gameplay control is now under the pointer (at 390 × 844, Play
 * Paper) and plays an unintended move. Within one double-click interval after PLAY NOW, the next pointer click is
 * swallowed in the capture phase on window, before React's root listener sees it, if it lands where PLAY NOW was
 * (its box plus a finger-drift margin). The guard then releases: clicks elsewhere, keyboard activation and all
 * later input are unaffected.
 * A time window is used because a tap's click count (event.detail) is not reliable on iOS Safari.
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
const moveLabels = { rock: "Rock", paper: "Paper", scissors: "Scissors" };

export function GameScreen() { const [entryView, setEntryView] = useState<EntryView>("landing"); const [helpOpen, setHelpOpen] = useState(false); const game = useGameController(DEFAULT_SETUP); const playNowSetup = useRef<GameSetup | null>(null);
// RPS-011: presentation-only view of the resolved round (held score, round, status; input lock).
const presentation = useRoundPresentation({
  latestRound: game.latestRound,
  score: game.match?.score ?? NO_SCORE,
  status: game.match?.status ?? "ready",
});
const moveSelectionRef = useRef<HTMLDivElement>(null);
// PLAY NOW double-tap guard (see guardPlayNowTransition): removed when it expires or the screen unmounts.
const releasePlayNowGuard = useRef<(() => void) | null>(null);
useEffect(() => () => releasePlayNowGuard.current?.(), []);
// RPS-012 AC-12-06: the gameplay action last attempted, so a failure is titled by what failed (UI state only;
// the Controller error contract is unchanged). Unknown defaults to a move, the existing behaviour.
const [lastAction, setLastAction] = useState<FailedAction>("move");
const errorCopy = actionErrorCopy[lastAction];
const submitMove = (move: Parameters<typeof game.submitMove>[0]) => {
  setLastAction("move");
  game.submitMove(move);
};
const retryMove = () => {
  setLastAction("move");
  game.retry();
};
const latestRoundId = game.latestRound?.id;
const latestPlayerMove = game.latestRound?.playerMove;
const matchStatus = game.match?.status;
// RPS-011 §8 / AC-16 (PO clarification A-5): after a completed presentation, return focus to the move the
// player used only if focus was lost (document.body) or is still in the move-selection group. Focus the user
// moved elsewhere is kept. A finished match keeps its existing focus behaviour; a cancelled presentation never
// completes, so Abandon / End never restore focus.
useEffect(() => {
  if (!presentation.completedRoundId || presentation.completedRoundId !== latestRoundId) return;
  if (matchStatus !== "in_progress" || !latestPlayerMove) return;
  const group = moveSelectionRef.current;
  const focused = document.activeElement;
  const focusLost = focused === null || focused === document.body;
  if (!group || !(focusLost || group.contains(focused))) return;
  group.querySelector<HTMLButtonElement>(`button[aria-label="Play ${moveLabels[latestPlayerMove]}"]`)?.focus();
}, [presentation.completedRoundId, latestRoundId, latestPlayerMove, matchStatus]);
// RPS-011 §7: cancel the presentation before the existing Controller action.
const endMatch = () => {
  presentation.cancel();
  setLastAction("end");
  game.completeEndless();
};
const abandonMatch = () => {
  presentation.cancel();
  setLastAction("abandon");
  game.abandon();
};
const replay = () => {
  presentation.cancel();
  setLastAction("replay");
  game.replay();
};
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
const returnHome = () => {
  presentation.cancel();
  game.returnToSetup();
  setEntryView("landing");
  setHelpOpen(false);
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
); if (game.phase === "setup") return <main className="game-shell"><MatchSetup mode={game.setup.mode} difficulty={game.setup.difficulty} onModeChange={(mode) => {
  changeSetup({ mode });
}}
onDifficultyChange={(difficulty) => {
  changeSetup({ difficulty });
}} onStart={game.startMatch} onBackHome={() => setEntryView("landing")} /></main>; if (!game.match) return <main className="game-shell"><section className="game-card mx-auto max-w-xl p-6" role="alert" data-error-code={game.error?.code}><h1 className="text-xl font-bold">{startErrorCopy.title}</h1><p className="mt-2 text-slate-600">{startErrorCopy.message}</p><div className="mt-5"><GameActions phase={game.phase} match={null} onEnd={endMatch} onAbandon={abandonMatch} onRetry={retryMove} onReplay={replay} onReturnToSetup={returnHome} /></div></section></main>; // RPS-011 §6 / AC-10: a final round shows MatchResult only after its presentation completes.
const terminal = presentation.visibleStatus === "completed" || presentation.visibleStatus === "abandoned";
// RPS-012 AC-12-10: the Controller's actual status. On a final round it is terminal from the move, 3.7 s before the
// presented result, so the live region becomes assertive before the final-result text is written.
const matchFinished = game.match.status === "completed" || game.match.status === "abandoned"; return <main className="game-shell"><section className="game-card mx-auto w-full max-w-3xl p-5 sm:p-8"><GameHeader mode={game.match.mode} difficulty={game.match.difficulty!} status={presentation.visibleStatus} /><div className="gameplay-body mt-6 grid gap-5">{/* RPS-012 AC-12-10: fixed child positions keep the live region
  (RoundFeedback) mounted from the gameplay view into the result view; it is keyed by match so Play again starts a
  new region. The visible MatchResult is not a live region; the region announces the final result. */}
{terminal && <MatchResult match={game.match} />}
{!terminal && <Scoreboard score={presentation.visibleScore} />}
{!terminal && (
  <PlayArea
    round={presentation.visibleRound}
    stage={presentation.stage}
    beat={presentation.beat}
    presentedRound={presentation.presentedRound}
  />
)}
<RoundFeedback
  key={game.match.id}
  round={presentation.visibleRound}
  finalMatch={terminal ? game.match : null}
  politeness={matchFinished ? "assertive" : "polite"}
/>
{!terminal && (
  <div ref={moveSelectionRef}>
    <MoveSelection
      disabled={presentation.presenting || game.phase === "resolving" || game.phase === "error"}
      onSelect={submitMove}
    />
  </div>
)}{game.error && <section role="alert" data-error-code={game.error.code} className="rounded-xl border border-red-800 bg-red-50 p-4"><h2 className="font-semibold text-slate-950">{errorCopy.title}</h2><p className="mt-1 text-sm text-slate-700">{errorCopy.message}</p></section>}<GameActions phase={game.phase} match={game.match} presenting={presentation.presenting} canRetry={lastAction === "move"} onEnd={endMatch} onAbandon={abandonMatch} onRetry={retryMove} onReplay={replay} onReturnToSetup={returnHome} /></div></section></main>; }
