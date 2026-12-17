"use client";

import { useCallback, useEffect, useState } from "react";
import { ResultDirectionArrow } from "@/features/game/components/quick-play/result-direction-arrow";
import type { Move } from "@/features/game/types/domain";
import { MOVE_SAFETY_MS, matchPollMs, toMatchClock, type MatchClock } from "../match-clock";
import {
  MATCH_FORMAT_LABEL,
  SEAT_ROLE_LABEL,
  toMatchViewModel,
  type MatchViewModel,
  type RoundViewModel,
  type ViewerOutcome,
} from "../match-result";
import { CLIENT_VERSION, CLIENT_VERSION_HEADER } from "../room-code";
import type { MatchStateView } from "../server-api";
import { BackToLobby } from "./back-to-lobby";
import { LeaveRoom, useLeaveToLobby } from "./leave-room";
import { matchErrorMessage } from "./messages";
import { OnlineErrorScreen } from "./online-error-screen";
import { FindNewMatch } from "./quick-match";
import { usePresenceActivity, usePresencePlace } from "./presence-provider";
import { RematchPanel } from "./rematch-panel";
import { ConnectionNotice, useConnection } from "./use-connection";
import { useServerTime } from "./use-server-time";

/** A move sent a moment before the server opens the round is sent once more after this time. */
const NOT_OPEN_RETRY_MS = 500;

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

/** Newer (or equal) authoritative state replaces the view; stale responses are ignored. */
function newest(current: MatchStateView, next: MatchStateView) {
  return next.stateVersion >= current.stateVersion ? next : current;
}

/** The pause before a round: one small line, so it is not mistaken for the move time ("Time left") it follows. */
function PauseCountdown({ label, seconds }: { label: string; seconds: number }) {
  return (
    <p className="online-match__pause" role="timer" aria-live="off" data-testid="match-clock">
      {label} <span data-testid="match-clock-seconds">{seconds}</span>s
    </p>
  );
}

/** The countdown and its label. Screen readers get the label once, not every second. */
function Countdown({ label, seconds }: { label: string; seconds: number }) {
  return (
    <p className="online-match__clock" role="timer" aria-live="off" data-testid="match-clock">
      <span className="online-match__clock-label">{label}</span>{" "}
      <span className="online-match__clock-seconds" data-testid="match-clock-seconds">
        {seconds}
      </span>
    </p>
  );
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

const playedOrNot = (move: Move | null, timedOut: boolean) => (move ? MOVE_LABEL[move] : timedOut ? "Did not play" : "—");

/**
 * The two panels' content. The opponent's move is shown only for a RESOLVED round (the round result, or the last
 * round of a completed match); it is never in the server payload for the round being played.
 */
function panelsFor(
  view: MatchViewModel,
  showRoundResult: boolean,
  clock: MatchClock | null,
  quick: boolean,
): { you: PanelData; opponent: PanelData } {
  if (view.phase === "cancelled" || view.phase === "unsupported") {
    const panel: PanelData = { move: null, status: "—", winner: false };
    return { you: panel, opponent: panel };
  }
  if (view.forfeit) {
    // WS-06: the round being played was never resolved; no hands are shown, only who left and who won.
    const left = (isYou: boolean) => view.forfeit?.byViewer === isYou;
    const panel = (isYou: boolean): PanelData => ({
      move: null,
      status: left(isYou) ? (quick ? "Left the match" : "Left the room") : "Wins by forfeit",
      winner: !left(isYou),
    });
    return { you: panel(true), opponent: panel(false) };
  }
  if (view.phase === "completed") {
    const won = (isYou: boolean) => view.outcome !== null && view.outcome !== "draw" && (view.outcome === "win") === isYou;
    return {
      you: { move: view.viewerMove, status: playedOrNot(view.viewerMove, view.lastRound?.timedOut === "viewer"), winner: won(true) },
      opponent: {
        move: view.opponentMove,
        status: playedOrNot(view.opponentMove, view.lastRound?.timedOut === "opponent"),
        winner: won(false),
      },
    };
  }
  if (showRoundResult && view.lastRound) {
    const { viewerMove, opponentMove, outcome, timedOut } = view.lastRound;
    return {
      you: { move: viewerMove, status: playedOrNot(viewerMove, timedOut === "viewer"), winner: outcome === "win" },
      opponent: { move: opponentMove, status: playedOrNot(opponentMove, timedOut === "opponent"), winner: outcome === "lose" },
    };
  }
  if (clock?.phase === "get-ready" || clock?.phase === "break") {
    const status = clock.phase === "break" ? "Did not play" : "Get ready";
    return { you: { move: null, status, winner: false }, opponent: { move: null, status, winner: false } };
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
 *
 * Online MVP Phase 1: a match with a clock (`roundOpensAt` in the state) adds the Get Ready countdown, the pause after a
 * result with Next Round, the move countdown, the replay after nobody played and the cancelled match. The page asks
 * through the sync route and only displays the server's times: it opens the buttons at the opening time and closes them
 * at the deadline, but the database alone decides what counts. A match without a clock behaves exactly as before.
 *
 * Quick Match: the same match without a room. Leaving it forfeits the match itself, and afterwards there is no rematch
 * but a new search (PO-ON-12).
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
  const roundKey = `${match.currentRound}:${match.roundAttempt ?? 1}`;
  const [roundShown, setRoundShown] = useState(roundKey);
  if (roundKey !== roundShown) {
    setRoundShown(roundKey);
    setLocalMove(null);
    setError(null);
  }
  const matchId = initialMatch.matchId;
  const completed = match.status === "completed";
  const playing = match.status === "ready" || match.status === "in_progress";
  usePresencePlace(!playing || lost ? "room" : "match");
  usePresenceActivity(`${matchId}:${match.status}`);

  // Phase 1 match clock. `timed`: the server runs a clock for this match now. `versioned`: created with a clock, so the
  // read route wants to know that this page understands it (also while the clock is switched off).
  const timed = match.syncRequired === true;
  const versioned = match.roundAttempt !== undefined;
  const { now, observe } = useServerTime(initialMatch.serverNow, timed && playing && !lost);
  const clock = toMatchClock(match, now);
  const [pressing, setPressing] = useState(false);

  const { leaving, leavingRef, onLeavingChange, finishLeaving } = useLeaveToLobby();
  const { connectionLost, report } = useConnection();

  const receive = useCallback(
    (next: MatchStateView, sentAt: number) => {
      if (leavingRef.current) return;
      observe(next.serverNow, sentAt);
      setMatch((current) => newest(current, next));
    },
    [leavingRef, observe],
  );

  const refresh = useCallback(async () => {
    const sentAt = Date.now();
    const request = timed
      ? fetch(`/api/online/matches/${matchId}/sync`, { method: "POST", cache: "no-store" })
      : fetch(`/api/online/matches/${matchId}`, {
          cache: "no-store",
          ...(versioned ? { headers: { [CLIENT_VERSION_HEADER]: CLIENT_VERSION } } : {}),
        });
    const response = await request.catch((failure: unknown) => {
      report(null);
      throw failure;
    });
    report(response.status);
    const payload = (await response.json().catch(() => ({}))) as MatchResponse;
    if (response.ok && payload.match) {
      receive(payload.match, sentAt);
      return;
    }
    if (leavingRef.current) return;
    if (response.status === 401 || response.status === 404) setLost(matchErrorMessage(payload.error?.code));
  }, [leavingRef, matchId, receive, report, timed, versioned]);

  const pollMs = matchPollMs(clock, match.viewerMoveSubmitted);
  useEffect(() => {
    if (!playing || lost || leaving) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      if (cancelled) return;
      refresh().catch(() => {
        // Transient network failure: keep the last persisted state and retry on the next tick.
      });
    }, pollMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [playing, lost, leaving, pollMs, refresh]);

  // A timed match asks at once when the page opens, becomes visible or is online again, and just after a deadline.
  const checking = clock?.phase === "checking";
  useEffect(() => {
    if (!timed || !playing || lost || leaving) return;
    const ask = () => {
      if (document.visibilityState === "visible") refresh().catch(() => undefined);
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    window.addEventListener("online", ask);
    return () => {
      document.removeEventListener("visibilitychange", ask);
      window.removeEventListener("online", ask);
    };
  }, [timed, playing, lost, leaving, refresh]);
  useEffect(() => {
    if (!checking || lost || leaving) return;
    const timer = window.setTimeout(() => refresh().catch(() => undefined), MOVE_SAFETY_MS + 100);
    return () => window.clearTimeout(timer);
  }, [checking, lost, leaving, refresh]);

  // Once a timed round is open, the results before it count as seen, also if the clock is switched off later.
  const resolvedRounds = match.rounds?.length ?? 0;
  if (clock && clock.phase !== "break" && seenRounds < resolvedRounds) setSeenRounds(resolvedRounds);

  /** Next Round of a timed match: for exactly the round and attempt on screen; repeating it is safe. */
  async function pressNextRound() {
    if (pressing) return;
    setPressing(true);
    setError(null);
    try {
      const sentAt = Date.now();
      const response = await fetch(`/api/online/matches/${matchId}/ready`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ round: match.currentRound, attempt: match.roundAttempt }),
      });
      const payload = (await response.json().catch(() => ({}))) as MatchResponse;
      if (response.ok && payload.match) receive(payload.match, sentAt);
      else if (response.status === 401 || response.status === 404) setLost(matchErrorMessage(payload.error?.code));
      // Any other failure: the round still opens by itself.
      else setError(matchErrorMessage(payload.error?.code));
    } catch {
      setError("Connection problem. The next round starts by itself.");
    } finally {
      setPressing(false);
    }
  }

  async function submit(move: Move) {
    if (submitting || match.viewerMoveSubmitted || !playing) return;
    setSubmitting(move);
    setLocalMove(move);
    setError(null);
    const send = async () => {
      const sentAt = Date.now();
      const response = await fetch(`/api/online/matches/${matchId}/moves`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // `round` is omitted for a match without round numbers (before WS-04): the server then uses the current round.
        // `attempt` exists only in a match with a clock; an older database does not know it.
        body: JSON.stringify({ move, round: match.currentRound, attempt: match.roundAttempt }),
      });
      return { sentAt, response, payload: (await response.json().catch(() => ({}))) as MatchResponse };
    };
    try {
      let sent = await send();
      if (sent.payload.error?.code === "ROUND_NOT_OPEN") {
        // This device's estimate was slightly early: the same move once more.
        await new Promise((resolve) => window.setTimeout(resolve, NOT_OPEN_RETRY_MS));
        sent = await send();
      }
      const { sentAt, response, payload } = sent;
      if (response.ok && payload.match) {
        // `accepted: false`: the time was up; the state in the answer shows what happened instead.
        if (payload.match.accepted === false) setLocalMove(null);
        receive(payload.match, sentAt);
      } else if (response.status === 401 || response.status === 404) {
        setLost(matchErrorMessage(payload.error?.code));
      } else if (
        payload.error?.code === "MOVE_ALREADY_SUBMITTED" ||
        payload.error?.code === "MATCH_NOT_ACTIVE" ||
        payload.error?.code === "ROUND_NOT_ACTIVE" ||
        payload.error?.code === "ROUND_NOT_OPEN"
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
    return <OnlineErrorScreen message={lost} testId="match-unavailable" />;
  }

  const view = toMatchViewModel(match, localMove);
  // With a clock the server decides how long a result stays, also after a refresh; without one, the player does.
  const onBreak = clock?.phase === "break";
  const showReplayNotice = onBreak && clock.replay;
  const showRoundResult =
    view.multiRound &&
    playing &&
    view.lastRound !== null &&
    (clock ? onBreak && !clock.replay : view.lastRound.round > seenRounds);
  const quick = match.sourceType === "quick_match";
  const panels = panelsFor(view, showRoundResult, clock, quick);
  // The stage of play on screen; with a clock, moves are offered only while the round is open.
  const phase = showRoundResult
    ? "round-result"
    : showReplayNotice
      ? "replay"
      : clock?.phase === "get-ready" || clock?.phase === "checking"
        ? clock.phase
        : view.phase;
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

  const upcoming = roundName({ type: view.stage, typeRound: view.tiebreakRound ?? view.currentRound });
  /** The pause before a round: Next Round, then who is still missing, and the countdown to the opening. */
  const nextRoundControls = clock ? (
    <>
      {clock.bothReady ? null : clock.viewerReady ? (
        <p role="status" className="online-match__ready-note" data-testid="match-next-waiting">
          Waiting for opponent…
        </p>
      ) : (
        <button
          type="button"
          className="online-button online-match__next"
          disabled={pressing}
          onClick={() => void pressNextRound()}
          data-testid="match-next-round"
        >
          {clock.replay ? "Replay round" : "Next round"}
        </button>
      )}
      <PauseCountdown
        label={clock.bothReady ? `${upcoming} starts in` : clock.replay ? "Replay in" : "Next round in"}
        seconds={clock.secondsLeft}
      />
    </>
  ) : null;

  const lobbyLink = <BackToLobby testId="match-back-to-lobby" />;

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

      {phase === "get-ready" && clock ? (
        <div className="online-match__get-ready" data-testid="match-get-ready">
          <p role="status" className="online-match__banner">
            Get Ready
          </p>
          <Countdown label={`${upcoming} starts in`} seconds={clock.secondsLeft} />
        </div>
      ) : null}

      {showReplayNotice ? (
        <div className="online-match__round-result" data-testid="match-replay">
          <p role="status" className="online-match__notice">
            Time&apos;s up! Nobody played, so this round is replayed. If nobody plays again, the match is cancelled.
          </p>
          {nextRoundControls}
        </div>
      ) : null}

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
          {shownRound.timedOut ? (
            <p className="online-match__notice" data-testid="round-timeout">
              {shownRound.timedOut === "viewer"
                ? "You did not play in time. Miss the next round too and you lose the match."
                : "Your opponent did not play in time."}
            </p>
          ) : null}
          {view.stage === "tiebreak" ? (
            // The next round is a Tie-break round: after the last Main Round without a winner, or after a Tie-break Draw.
            <p className="online-match__tiebreak-note" data-testid="tiebreak-notice">
              {shownRound.type === "main" ? "Tie-break! " : "Tie-break continues. "}
              The first round win takes the match.
            </p>
          ) : null}
          {nextRoundControls ?? (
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
          )}
        </div>
      ) : null}

      {clock?.phase === "open" ? (
        <Countdown label="Time left" seconds={clock.secondsLeft} />
      ) : null}

      {phase === "checking" ? (
        <p role="status" className="online-match__banner" data-testid="match-checking">
          Time&apos;s up. Checking…
        </p>
      ) : null}

      {phase === "choose" ? (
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

      {phase === "waiting" ? (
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
            data-end-reason={view.forfeit ? "forfeit" : view.lostByTimeouts ? "timeout" : "normal"}
          >
            {RESULT_TEXT[view.outcome]}
          </p>
        </div>
      ) : null}

      {view.forfeit ? (
        // WS-06: who left (by seat role, the same for both players) and the forfeit result for this viewer.
        <p className="online-match__forfeit" data-testid="match-forfeit" data-leaver-seat={view.forfeit.leaverSeat}>
          {quick
            ? view.forfeit.byViewer
              ? "You left the match. You lose by forfeit."
              : "Your opponent left the match. You win by forfeit!"
            : view.forfeit.byViewer
              ? "You left the room. You lose by forfeit."
              : `${SEAT_ROLE_LABEL[view.forfeit.leaverSeat]} left the room. You win by forfeit!`}
        </p>
      ) : null}

      {completed && !view.forfeit && view.lastRound?.timedOut ? (
        <p className="online-match__notice" data-testid="match-timeout">
          {view.lostByTimeouts
            ? view.lostByTimeouts === "viewer"
              ? "You missed two rounds in a row and lose the match."
              : "Your opponent missed two rounds in a row. You win the match!"
            : view.lastRound.timedOut === "viewer"
              ? "You did not play in time."
              : "Your opponent did not play in time."}
        </p>
      ) : null}

      {view.phase === "cancelled" ? (
        <div className="online-match__round-result" data-testid="match-cancelled">
          <p role="status" className="online-match__banner">
            Match cancelled
          </p>
          <p className="online-match__notice">
            Nobody played twice in a row. The match does not count as a win, draw or loss
            {quick ? "." : ", and the room is closed."}
          </p>
        </div>
      ) : null}

      {view.phase === "unsupported" ? (
        <p role="alert" className="online-match__notice" data-testid="match-unsupported">
          RPS ARENA was updated. Reload the page to see this match.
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

      {connectionLost && playing && !leaving ? <ConnectionNotice /> : null}

      {error ? (
        <p role="alert" className="online-error" data-testid="match-error">
          {error}
        </p>
      ) : null}

      {!playing ? (
        quick ? (
          <div className="online-match__after">
            {view.phase === "unsupported" ? null : <FindNewMatch />}
            {lobbyLink}
          </div>
        ) : view.forfeit || !completed ? (
          // WS-06: the room is closed; no rematch. Also after a cancelled match.
          lobbyLink
        ) : (
          // WS-05: REMATCH and Back to Lobby (which leaves the room), for every format.
          <RematchPanel
            matchId={matchId}
            roomId={match.roomId}
            opponentSeat={view.opponentSeat}
            onOpenMatch={onOpenMatch}
          />
        )
      ) : (
        <div className="online-match__exits">
          {match.roomId || quick ? (
            // WS-06: Back to Lobby ends the match by forfeit, after a confirmation. Anything else (browser back, refresh,
            // closing the tab, a lost connection) keeps the match: it can be resumed.
            <LeaveRoom
              roomId={match.roomId}
              forfeit
              expectedMatchId={matchId}
              backToLobbyTestId="match-back-to-lobby"
              leaving={leaving}
              onLeavingChange={onLeavingChange}
              onLeft={(result) =>
                finishLeaving(result, () => {
                  const next = result.match;
                  if (next && next.matchId === matchId) setMatch((current) => newest(current, next));
                  // Nothing was left: another match of this room is running by now. Show that one.
                  else if (next && result.accepted === false && onOpenMatch) onOpenMatch(next);
                  else void refresh().catch(() => undefined);
                })
              }
            />
          ) : (
            lobbyLink
          )}
        </div>
      )}
    </section>
  );
}
