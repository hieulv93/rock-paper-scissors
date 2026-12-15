import type { RoundResult } from "@/features/game/types/domain";
import { ResultDirectionArrow } from "./result-direction-arrow";
import { formatWinRate, type SessionSummary as Summary } from "./session-stats";

const badge: Record<RoundResult, { letter: string; name: string }> = {
  win: { letter: "W", name: "Win" },
  lose: { letter: "L", name: "Lose" },
  draw: { letter: "D", name: "Draw" },
};

/**
 * Quick Play session strip: the recent-results row (the last 10 rounds, oldest on the left, newest on the right)
 * above the session statistics. A new round is added on the right; beyond 10, the oldest leaves on the left.
 * An arrow above the row points from the oldest to the latest result (hidden, space kept, until there is one).
 * Each badge carries its letter (W / L / D) as well as its colour, an accessible name and a tooltip. Both rows have
 * a fixed height, so filling them never moves anything else on the screen.
 */
export function SessionSummary({ summary }: { summary: Summary }) {
  const { played, wins, losses, draws, winRate, recent } = summary;
  // `recent` is newest first (session-stats.ts); it is shown oldest → newest, left to right.
  const shown = [...recent].reverse();
  return (
    <section className="quick-play-session" aria-label="Session results" data-testid="session-summary">
      <div className="quick-play-session__history">
        <ResultDirectionArrow hidden={shown.length === 0} />
        <ol className="quick-play-session__recent" aria-label="Recent results, oldest to newest" data-testid="recent-results">
          {shown.length === 0 ? (
            <li className="quick-play-session__empty">No rounds yet</li>
          ) : (
            shown.map((entry, index) => {
              const { letter, name } = badge[entry.result];
              const round = played - (shown.length - 1 - index);
              return (
                <li
                  key={entry.roundId}
                  className={`quick-play-session__badge quick-play-session__badge--${entry.result}`}
                  aria-label={`Round ${round}: ${name}`}
                  title={`Round ${round}: ${name}`}
                  data-result={entry.result}
                >
                  <span aria-hidden="true">{letter}</span>
                </li>
              );
            })
          )}
        </ol>
      </div>
      <dl className="quick-play-session__stats" data-testid="session-stats">
        <div>
          <dt>Played</dt>
          <dd data-stat="played">{played}</dd>
        </div>
        <div>
          <dt>Wins</dt>
          <dd data-stat="wins">{wins}</dd>
        </div>
        <div>
          <dt>Losses</dt>
          <dd data-stat="losses">{losses}</dd>
        </div>
        <div>
          <dt>Draws</dt>
          <dd data-stat="draws">{draws}</dd>
        </div>
        <div>
          <dt>Win Rate</dt>
          <dd data-stat="win-rate">{formatWinRate(winRate)}</dd>
        </div>
      </dl>
    </section>
  );
}
