"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ResultDirectionArrow } from "@/features/game/components/quick-play/result-direction-arrow";
import type { Move } from "@/features/game/types/domain";
import {
  MATCH_FORMAT_LABEL,
  SEAT_ROLE_LABEL,
  toMatchViewModel,
  type MatchViewModel,
  type RoundViewModel,
  type ViewerOutcome,
} from "../match-result";
import type { MatchStateView } from "../server-api";
import { LeaveRoom } from "./leave-room";
import { matchErrorMessage } from "./messages";
import { usePresenceActivity, usePresencePlace } from "./presence-provider";
import { RematchPanel } from "./rematch-panel";

const POLL_MS = 2500;

const MOVES: { value: Move; label: string }[] = [
  { value: "rock", label: "Rock" },
  { value: "paper", label: "Paper" },
  { value: "scissors", label: "Scissors" },
];

const MOVE_LABEL: Record<Move, string> = { rock: "Rock", paper: "Paper", scissors: "Scissors" };

// Existing Quick Play hand artwork (static files, reused read-only): the viewer is Blue, the opponent is Red.
const HAND_SRC: Record<"you" | "opponent", Record<Move, string>> = {
  you: {
    rock: "/images/quick-play/hands/player-rock.svg",
    paper: "/images/quick-play/hands/player-paper.svg",
    scissors: "/images/quick-play/hands/player-scissors.svg",
  },
  opponent: {
    rock: "/images/quick-play/hands/computer-rock.svg",
    paper: "/images/quick-play/hands/computer-paper.svg",
    scissors: "/images/quick-play/hands/computer-scissors.svg",
  },
};

// Upper-case labels, as Computer Mode's result labels ("WIN" / "LOSE" / "DRAW").
const RESULT_TEXT = { win: "YOU WIN!", lose: "YOU LOSE!", draw: "DRAW!" } as const;
const ROUND_OUTCOME_TEXT: Record<ViewerOutcome, string> = { win: "You win", lose: "You lose", draw: "Draw" };
// Computer Mode's result badges (the Quick Play recent-results circles), reused by their global classes.
const ROUND_BADGE: Record<ViewerOutcome, { letter: string; name: string }> = {
  win: { letter: "W", name: "Win" },
  lose: { letter: "L", name: "Lose" },
  draw: { letter: "D", name: "Draw" },
};

type MatchResponse = { match?: MatchStateView; error?: { code?: string } };

/** "Round 2" for a Main Round, "Tie-break 1" for a Tie-break round. */
const roundName = (round: Pick<RoundViewModel, "type" | "typeRound">) =>
  round.type === "tiebreak" ? `Tie-break ${round.typeRound}` : `Round ${round.typeRound}`;

/**
 * One W / D / L badge per resolved round of this match, oldest on the left and latest on the right (the server's round
 * order, as in the list below it), under the direction arrow shared with Computer Mode.
 */
function RoundBadges({ rounds }: { rounds: RoundViewModel[] }) {
  return (
    <div className="online-match__badges" data-testid="match-round-badges">
      <div className="online-match__badges-track">
        <ResultDirectionArrow />
        <ol className="quick-play-session__recent" aria-label="Round results, oldest to newest">
          {rounds.map((round) => {
            const { letter, name } = ROUND_BADGE[round.outcome];
            const label = `${roundName(round)}: ${name}`;
            return (
              <li
                key={round.round}
                className={`quick-play-session__badge quick-play-session__badge--${round.outcome}`}
                aria-label={label}
                title={label}
                data-result={round.outcome}
              >
                <span aria-hidden="true">{letter}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

/**
 * Result screen only: no "Back to Computer Mode" footer, so REMATCH and BACK TO ONLINE LOBBY are its only actions. As for
 * the Leaderboard, Cache Components keeps this route in the DOM hidden by Activity after leaving, so the callback ref
 * disables the stylesheet while hidden; the Lobby keeps its footer.
 */
function ResultPageStyle() {
  return (
    <style
      data-testid="match-result-page-style"
      ref={(style) => {
        if (!style) return;
        style.media = "";
        return () => {
          style.media = "not all";
        };
      }}
    >
      {".online-page > .online-footer { display: none; }"}
    </style>
  );
}

/** Newer (or equal) authoritative state replaces the view; stale responses are ignored. */
function newest(current: MatchStateView, next: MatchStateView) {
  return next.stateVersion >= current.stateVersion ? next : current;
}

function Hand({ side, move }: { side: "you" | "opponent"; move: Move | null }) {
  if (!move) {
    return (
      <span aria-hidden="true" className="online-match__hand online-match__hand--hidden">
        ?
      </span>
    );
  }
  return (
    // Plain <img>, as in Quick Play: static SVG artwork served as-is.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={HAND_SRC[side][move]}
      alt=""
      aria-hidden="true"
      width={512}
      height={512}
      draggable={false}
      className="online-match__hand"
    />
  );
}

type PanelData = { move: Move | null; status: string; winner: boolean };

function PlayerPanel({ side, seat, panel }: { side: "you" | "opponent"; seat: 1 | 2; panel: PanelData }) {
  const isYou = side === "you";
  return (
    <div
      className={`online-match__player online-match__player--${side}${panel.winner ? " is-winner" : ""}`}
      data-testid={`match-player-${side}`}
      data-seat={seat}
    >
      <p className="online-match__name">
        {isYou ? "You" : "Opponent"} <span className="online-match__seat">P{seat}</span>
      </p>
      <Hand side={side} move={panel.move} />
      <p className="online-match__state" data-testid={`match-${side}-status`}>
        {panel.status}
      </p>
    </div>
  );
}

/**
 * The two panels' content. The opponent's move is shown only for a RESOLVED round (the round result, or the last
 * round of a completed match); it is never in the server payload for the round being played.
 */
function panelsFor(view: MatchViewModel, showRoundResult: boolean): { you: PanelData; opponent: PanelData } {
  if (view.forfeit) {
    // WS-06: the round being played was never resolved; no hands are shown, only who left and who won.
    const left = (isYou: boolean) => view.forfeit?.byViewer === isYou;
    const panel = (isYou: boolean): PanelData => ({
      move: null,
      status: left(isYou) ? "Left the room" : "Wins by forfeit",
      winner: !left(isYou),
    });
    return { you: panel(true), opponent: panel(false) };
  }
  if (view.phase === "completed") {
    const won = (isYou: boolean) => view.outcome !== null && view.outcome !== "draw" && (view.outcome === "win") === isYou;
    return {
      you: { move: view.viewerMove, status: view.viewerMove ? MOVE_LABEL[view.viewerMove] : "—", winner: won(true) },
      opponent: { move: view.opponentMove, status: view.opponentMove ? MOVE_LABEL[view.opponentMove] : "—", winner: won(false) },
    };
  }
  if (showRoundResult && view.lastRound) {
    const { viewerMove, opponentMove, outcome } = view.lastRound;
    return {
      you: { move: viewerMove, status: viewerMove ? MOVE_LABEL[viewerMove] : "—", winner: outcome === "win" },
      opponent: { move: opponentMove, status: opponentMove ? MOVE_LABEL[opponentMove] : "—", winner: outcome === "lose" },
    };
  }
  const youStatus =
    view.phase === "waiting" ? (view.viewerMove ? `${MOVE_LABEL[view.viewerMove]} locked` : "Locked in") : "Your move";
  return {
    you: { move: view.viewerMove, status: youStatus, winner: false },
    opponent: { move: null, status: view.opponentSubmitted ? "Locked in" : "Choosing…", winner: false },
  };
}

/**
 * WS-03D Online match, extended by WS-04 for Best of 3 / Best of 5 with Main Rounds and Tie-break. Main Round progress
 * ("Round 2 of 3") and the Main Round score stay in the progress line; the Tie-break has its own badge, round labels
 * and history rows. Renders the server's viewer-specific state only:
 * the opponent's move for the round being played is never in the payload, and every round and match result comes
 * from the server. Polls while the match is active, stops when completed or access is lost, keeps the last state
 * through transient network errors and ignores stale responses by stateVersion. A submitted move is locked: the
 * buttons disappear and the database rejects changes. Each move is sent with its round number, so a retry can never
 * land in a later round.
 */
export function OnlineMatch({
  initialMatch,
  onOpenMatch,
}: {
  initialMatch: MatchStateView;
  /** WS-05: opens the match created by an accepted rematch (same room) in place of this one. */
  onOpenMatch?: (match: MatchStateView) => void;
}) {
  const [match, setMatch] = useState(initialMatch);
  const [localMove, setLocalMove] = useState<Move | null>(null);
  const [submitting, setSubmitting] = useState<Move | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  // Rounds whose result this player has already seen. Rounds resolved before this view opened (refresh / re-entry)
  // count as seen; a round resolved while watching is presented until the player continues with "Next round".
  const [seenRounds, setSeenRounds] = useState(() => initialMatch.rounds?.length ?? 0);
  // A new round starts with no selection (React's derived-state pattern instead of an Effect).
  const [roundShown, setRoundShown] = useState(initialMatch.currentRound);
  if (match.currentRound !== roundShown) {
    setRoundShown(match.currentRound);
    setLocalMove(null);
  }
  const matchId = initialMatch.matchId;
  const completed = match.status === "completed";
  usePresencePlace(completed || lost ? "room" : "match");
  usePresenceActivity(`${matchId}:${match.status}`);

  const refresh = useCallback(async () => {
    const response = await fetch(`/api/online/matches/${matchId}`, { cache: "no-store" });
    const payload = (await response.json().catch(() => ({}))) as MatchResponse;
    if (response.ok && payload.match) {
      const next = payload.match;
      setMatch((current) => newest(current, next));
      return;
    }
    if (response.status === 401 || response.status === 404) setLost(matchErrorMessage(payload.error?.code));
  }, [matchId]);

  useEffect(() => {
    if (completed || lost) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      if (cancelled) return;
      refresh().catch(() => {
        // Transient network failure: keep the last persisted state and retry on the next tick.
      });
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [completed, lost, refresh]);

  async function submit(move: Move) {
    if (submitting || match.viewerMoveSubmitted || completed) return;
    setSubmitting(move);
    setLocalMove(move);
    setError(null);
    try {
      const response = await fetch(`/api/online/matches/${matchId}/moves`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // `round` is omitted for a match without round numbers (before WS-04): the server then uses the current round.
        body: JSON.stringify({ move, round: match.currentRound }),
      });
      const payload = (await response.json().catch(() => ({}))) as MatchResponse;
      if (response.ok && payload.match) {
        const next = payload.match;
        setMatch((current) => newest(current, next));
      } else if (response.status === 401 || response.status === 404) {
        setLost(matchErrorMessage(payload.error?.code));
      } else if (
        payload.error?.code === "MOVE_ALREADY_SUBMITTED" ||
        payload.error?.code === "MATCH_NOT_ACTIVE" ||
        payload.error?.code === "ROUND_NOT_ACTIVE"
      ) {
        // Another tab already locked a move or the match moved on: show the persisted state.
        setLocalMove(null);
        await refresh().catch(() => undefined);
      } else {
        setLocalMove(null);
        setError(matchErrorMessage(payload.error?.code));
      }
    } catch {
      // The move may or may not have reached the server; retrying the same move is safe (idempotent).
      setError("Connection problem. Tap your move again to retry.");
    } finally {
      setSubmitting(null);
    }
  }

  if (lost) {
    return (
      <p role="alert" className="online-error" data-testid="match-unavailable">
        {lost}
      </p>
    );
  }

  const view = toMatchViewModel(match, localMove);
  const showRoundResult = view.multiRound && !completed && view.lastRound !== null && view.lastRound.round > seenRounds;
  const panels = panelsFor(view, showRoundResult);
  const phase = showRoundResult ? "round-result" : view.phase;
  // The round on screen: the resolved round being presented, otherwise the round being played.
  const shownRound = showRoundResult ? view.lastRound : null;
  const shownStage = shownRound ? shownRound.type : view.stage;
  const roundLabel = completed
    ? "Final score"
    : shownStage === "tiebreak"
      ? `Main rounds ${view.maxRounds} of ${view.maxRounds}`
      : `Round ${shownRound ? shownRound.typeRound : view.currentRound} of ${view.maxRounds}`;
  const tiebreakLabel = completed
    ? view.stage === "tiebreak" && !view.forfeit
      ? `Decided in Tie-break · Round ${view.tiebreakRound}`
      : null
    : shownStage === "tiebreak"
      ? `Tie-break · Round ${shownRound ? shownRound.typeRound : view.tiebreakRound}`
      : null;

  const lobbyLink = (
    <Link
      href="/online"
      prefetch={false}
      className={completed ? "primary-button online-match__lobby" : "online-match__leave"}
      data-testid="match-back-to-lobby"
    >
      Back to Online Lobby
    </Link>
  );

  return (
    <section
      aria-label="Online match"
      className="online-card online-match"
      data-testid="online-match"
      data-phase={phase}
      data-format={view.format}
      data-stage={view.stage}
      data-state-version={match.stateVersion}
    >
      {completed ? <ResultPageStyle /> : null}
      <h2 className="online-subheading online-match__title">{MATCH_FORMAT_LABEL[view.format]}</h2>

      {view.multiRound ? (
        <div className="online-match__progress" data-testid="match-progress">
          <span className="online-match__round" data-testid="match-round">
            {roundLabel}
          </span>
          <span
            className="online-match__score"
            data-testid="match-score"
            aria-label={`Score: you ${view.viewerWins}, opponent ${view.opponentWins}`}
          >
            <span className="online-match__score-you">{view.viewerWins}</span>
            <span aria-hidden="true"> – </span>
            <span className="online-match__score-opponent">{view.opponentWins}</span>
          </span>
          {tiebreakLabel ? (
            <span className="online-match__tiebreak" data-testid="match-tiebreak">
              {tiebreakLabel}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="online-match__arena">
        <PlayerPanel side="you" seat={view.viewerSeat} panel={panels.you} />
        <span aria-hidden="true" className="online-match__vs">
          VS
        </span>
        <PlayerPanel side="opponent" seat={view.opponentSeat} panel={panels.opponent} />
      </div>

      {shownRound ? (
        <div
          className="online-match__round-result"
          data-testid="round-result"
          data-outcome={shownRound.outcome}
          data-type={shownRound.type}
        >
          {/* Same light result panel and outcome colours as the final result, so the colours stay readable. */}
          <div className="online-match__result">
            <p
              role="status"
              className={`online-match__round-label online-match__result-label--${shownRound.outcome}`}
            >
              {roundName(shownRound)} · {RESULT_TEXT[shownRound.outcome]}
            </p>
          </div>
          {view.stage === "tiebreak" ? (
            // The next round is a Tie-break round: after the last Main Round without a winner, or after a Tie-break Draw.
            <p className="online-match__tiebreak-note" data-testid="tiebreak-notice">
              {shownRound.type === "main" ? "Tie-break! " : "Tie-break continues. "}
              The first round win takes the match.
            </p>
          ) : null}
          <button
            type="button"
            className="online-button online-match__next"
            onClick={() => {
              setSeenRounds(shownRound.round);
              setLocalMove(null);
            }}
            data-testid="match-next-round"
          >
            Next round
          </button>
        </div>
      ) : null}

      {!showRoundResult && view.phase === "choose" ? (
        <div role="group" aria-label="Choose your move" className="online-match__moves" data-testid="match-moves">
          {MOVES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              className={`online-match__move${submitting === value || localMove === value ? " is-selected" : ""}`}
              disabled={submitting !== null}
              onClick={() => void submit(value)}
              aria-label={`Play ${label}`}
              data-testid={`match-move-${value}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={HAND_SRC.you[value]} alt="" aria-hidden="true" width={512} height={512} draggable={false} />
              <span>{submitting === value ? "Sending…" : label}</span>
            </button>
          ))}
        </div>
      ) : null}

      {!showRoundResult && view.phase === "waiting" ? (
        <p role="status" className="online-match__banner" data-testid="match-waiting">
          {view.opponentSubmitted ? "Revealing…" : "Waiting for opponent…"}
        </p>
      ) : null}

      {view.outcome ? (
        <div className="online-match__result">
          <p
            role="status"
            className={`online-match__result-label online-match__result-label--${view.outcome}`}
            data-testid="match-result"
            data-outcome={view.outcome}
            data-end-reason={view.forfeit ? "forfeit" : "normal"}
          >
            {RESULT_TEXT[view.outcome]}
          </p>
        </div>
      ) : null}

      {view.forfeit ? (
        // WS-06: who left (by seat role, the same for both players) and the forfeit result for this viewer.
        <p className="online-match__forfeit" data-testid="match-forfeit" data-leaver-seat={view.forfeit.leaverSeat}>
          {view.forfeit.byViewer
            ? "You left the room. You lose by forfeit."
            : `${SEAT_ROLE_LABEL[view.forfeit.leaverSeat]} left the room. You win by forfeit!`}
        </p>
      ) : null}

      {completed && view.multiRound && view.rounds.length > 0 ? <RoundBadges rounds={view.rounds} /> : null}

      {completed && view.multiRound ? (
        <ol className="online-match__history" data-testid="match-history" aria-label="Rounds">
          {view.rounds.map((round) => (
            <li
              key={round.round}
              data-outcome={round.outcome}
              data-type={round.type}
              className={round.type === "tiebreak" ? "online-match__history-tiebreak" : undefined}
            >
              <span className="online-match__history-round">{roundName(round)}</span>
              <span>
                {round.viewerMove ? MOVE_LABEL[round.viewerMove] : "—"} vs{" "}
                {round.opponentMove ? MOVE_LABEL[round.opponentMove] : "—"}
              </span>
              <span className={`online-match__history-outcome online-match__history-outcome--${round.outcome}`}>
                {ROUND_OUTCOME_TEXT[round.outcome]}
              </span>
            </li>
          ))}
        </ol>
      ) : null}

      {error ? (
        <p role="alert" className="online-error" data-testid="match-error">
          {error}
        </p>
      ) : null}

      {completed ? (
        view.forfeit ? (
          // WS-06: the room is closed; no rematch.
          lobbyLink
        ) : (
          // WS-05: REMATCH and Back to Online Lobby (which leaves the room), for every format.
          <RematchPanel
            matchId={matchId}
            roomId={match.roomId}
            opponentSeat={view.opponentSeat}
            onOpenMatch={onOpenMatch}
          />
        )
      ) : (
        <div className="online-match__exits">
          {/* Leaving the page (this link, back, refresh, closing the tab) keeps the match: it can be resumed. */}
          {lobbyLink}
          {match.roomId ? (
            // WS-06: only this explicit action ends the match by forfeit.
            <LeaveRoom
              roomId={match.roomId}
              forfeit
              onLeft={(result) => {
                const next = result.match;
                if (next && next.matchId === matchId) setMatch((current) => newest(current, next));
                else void refresh().catch(() => undefined);
              }}
            />
          ) : null}
        </div>
      )}
    </section>
  );
}
