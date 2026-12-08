import type { Match, Round } from "@/features/game/types/domain";
const feedback = { win: "You won this round", lose: "Computer won this round", draw: "This round was a draw" };

/** Announcement text for a finished match; same title wording as the visible MatchResult. */
export function finalResultAnnouncement(match: Match) {
  const title = match.status === "abandoned" ? "Match abandoned" : match.winner === "player" ? "You won the match" : match.winner === "computer" ? "Computer won the match" : "The match ended in a draw";
  const { playerWins, draws, computerWins } = match.score;
  return `${title}. Final score: You ${playerWins}, Draws ${draws}, Computer ${computerWins}.`;
}

/**
 * RPS-012 AC-12-10 (PO-approved): the single live region of a match. It stays mounted from before round 1 until the
 * final result (GameScreen keeps it in a fixed position and keys it by match id); only its content changes.
 * - Round results: polite, written when a round settles at 3.7 s (RPS-011 holds `round` until then).
 * - Final result (`finalMatch`): visually hidden text, because the visible MatchResult is shown instead.
 * - `politeness` comes from GameScreen: assertive once the match has actually finished, which for a final round is
 *   at the move (3.7 s before the result text is written), so the priority changes before the content.
 * `aria-atomic` makes each update one announcement.
 */
export function RoundFeedback({ round, finalMatch = null, politeness = "polite" }: { round: Round | null; finalMatch?: Match | null; politeness?: "polite" | "assertive" }) {
  return (
    <div role="status" aria-live={politeness} aria-atomic="true" data-testid="round-feedback" className={finalMatch ? "sr-only" : undefined}>
      {finalMatch ? (
        <p>{finalResultAnnouncement(finalMatch)}</p>
      ) : round ? (
        <section className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="font-semibold text-slate-950">{feedback[round.result]}</h2><p className="mt-1 text-sm text-slate-600">Round {round.roundNumber}: You played {round.playerMove}; the computer played {round.computerMove}.</p></section>
      ) : (
        <p className="min-h-6 text-sm text-slate-600">Choose Rock, Paper, or Scissors to play.</p>
      )}
    </div>
  );
}
