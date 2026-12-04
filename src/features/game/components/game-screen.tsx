"use client";
import { useGameController } from "@/features/game/controllers/use-game-controller";
import type { Difficulty, GameMode } from "@/features/game/types/domain";
import { GameActions } from "./game-actions";
import { GameHeader } from "./game-header";
import { MatchResult } from "./match-result";
import { MatchSetup } from "./match-setup";
import { MoveSelection } from "./move-selection";
import { PlayArea } from "./play-area";
import { RoundFeedback } from "./round-feedback";
import { Scoreboard } from "./scoreboard";
export function GameScreen() { const game = useGameController(); const changeSetup = (change: Partial<{ mode: GameMode; difficulty: Difficulty }>) => game.setSetup({ ...game.setup, ...change }); if (game.phase === "setup") return <main className="game-shell"><MatchSetup mode={game.setup.mode} difficulty={game.setup.difficulty} onModeChange={(mode) => {
  changeSetup({ mode });
}}
onDifficultyChange={(difficulty) => {
  changeSetup({ difficulty });
}} onStart={game.startMatch} /></main>; if (!game.match) return <main className="game-shell"><section className="game-card mx-auto max-w-xl p-6" role="alert"><h1 className="text-xl font-bold">Unable to start the match</h1><p className="mt-2 text-slate-600">{game.error?.message ?? "Please return to setup and try again."}</p><div className="mt-5"><GameActions phase={game.phase} match={null} onEnd={game.completeEndless} onAbandon={game.abandon} onRetry={game.retry} onReplay={game.replay} onReturnToSetup={game.returnToSetup} /></div></section></main>; const terminal = game.match.status === "completed" || game.match.status === "abandoned"; return <main className="game-shell"><section className="game-card mx-auto w-full max-w-3xl p-5 sm:p-8"><GameHeader mode={game.match.mode} difficulty={game.match.difficulty!} status={game.match.status} /><div className="mt-6 grid gap-5">{terminal ? (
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
)}{game.error && <section role="alert" className="rounded-xl border border-red-800 bg-red-50 p-4"><h2 className="font-semibold text-slate-950">That move could not be completed</h2><p className="mt-1 text-sm text-slate-700">{game.error.message}</p></section>}<GameActions phase={game.phase} match={game.match} onEnd={game.completeEndless} onAbandon={game.abandon} onRetry={game.retry} onReplay={game.replay} onReturnToSetup={game.returnToSetup} /></div></section></main>; }
