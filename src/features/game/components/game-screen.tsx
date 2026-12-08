"use client";
import { useRef, useState } from "react";
import { useGameController, type GameSetup } from "@/features/game/controllers/use-game-controller";
import type { Difficulty, GameMode } from "@/features/game/types/domain";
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

export function GameScreen() { const [entryView, setEntryView] = useState<EntryView>("landing"); const [helpOpen, setHelpOpen] = useState(false); const game = useGameController(DEFAULT_SETUP); const playNowSetup = useRef<GameSetup | null>(null);
// RPS-010 FR-04 (§4.6): latest selection, default fallback, then start. Ignores a repeated activation once a match exists (R-12).
// playNowSetup also ignores a second activation handled by the same render (stale closure); every controller update
// returns a new setup object, so the guard releases itself on the next state change.
const handlePlayNow = () => {
  if (game.phase !== "setup" || playNowSetup.current === game.setup) return;
  playNowSetup.current = game.setup;
  game.setSetup({
    mode: game.setup.mode ?? DEFAULT_SETUP.mode,
    difficulty: game.setup.difficulty ?? DEFAULT_SETUP.difficulty,
  });
  game.startMatch();
};
// RPS-010 FR-31: every return path clears the match (setup is retained) and shows Landing.
const returnHome = () => {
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
}} onStart={game.startMatch} onBackHome={() => setEntryView("landing")} /></main>; if (!game.match) return <main className="game-shell"><section className="game-card mx-auto max-w-xl p-6" role="alert"><h1 className="text-xl font-bold">Unable to start the match</h1><p className="mt-2 text-slate-600">{game.error?.message ?? "Please return to setup and try again."}</p><div className="mt-5"><GameActions phase={game.phase} match={null} onEnd={game.completeEndless} onAbandon={game.abandon} onRetry={game.retry} onReplay={game.replay} onReturnToSetup={returnHome} /></div></section></main>; const terminal = game.match.status === "completed" || game.match.status === "abandoned"; return <main className="game-shell"><section className="game-card mx-auto w-full max-w-3xl p-5 sm:p-8"><GameHeader mode={game.match.mode} difficulty={game.match.difficulty!} status={game.match.status} /><div className="mt-6 grid gap-5">{terminal ? (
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
