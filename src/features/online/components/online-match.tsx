"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { Move } from "@/features/game/types/domain";
import { toMatchViewModel, type MatchViewModel } from "../match-result";
import type { MatchStateView } from "../server-api";
import { matchErrorMessage } from "./messages";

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

type MatchResponse = { match?: MatchStateView; error?: { code?: string } };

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

function PlayerPanel({ view, side }: { view: MatchViewModel; side: "you" | "opponent" }) {
  const isYou = side === "you";
  const seat = isYou ? view.viewerSeat : view.opponentSeat;
  const move = isYou ? view.viewerMove : view.opponentMove;
  const winner =
    view.outcome !== null && view.outcome !== "draw" && (view.outcome === "win") === isYou;

  let status: string;
  if (view.phase === "completed") status = move ? MOVE_LABEL[move] : "—";
  else if (isYou) status = view.phase === "waiting" ? (move ? `${MOVE_LABEL[move]} locked` : "Locked in") : "Your move";
  else status = view.opponentSubmitted ? "Locked in" : "Choosing…";

  return (
    <div
      className={`online-match__player online-match__player--${side}${winner ? " is-winner" : ""}`}
      data-testid={`match-player-${side}`}
      data-seat={seat}
    >
      <p className="online-match__name">
        {isYou ? "You" : "Opponent"} <span className="online-match__seat">P{seat}</span>
      </p>
      <Hand side={side} move={view.phase === "completed" || isYou ? move : null} />
      <p className="online-match__state" data-testid={`match-${side}-status`}>
        {status}
      </p>
    </div>
  );
}

/**
 * WS-03D Online Single Round. Renders the server's viewer-specific state only: the opponent's move is never in the
 * payload before completion, and the result comes from the server's winnerSeat. Polls while the match is active,
 * stops when completed or access is lost, keeps the last state through transient network errors and ignores stale
 * responses by stateVersion. A submitted move is locked: the buttons disappear and the database rejects changes.
 */
export function OnlineMatch({ initialMatch }: { initialMatch: MatchStateView }) {
  const [match, setMatch] = useState(initialMatch);
  const [localMove, setLocalMove] = useState<Move | null>(null);
  const [submitting, setSubmitting] = useState<Move | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const matchId = initialMatch.matchId;
  const completed = match.status === "completed";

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
        body: JSON.stringify({ move }),
      });
      const payload = (await response.json().catch(() => ({}))) as MatchResponse;
      if (response.ok && payload.match) {
        const next = payload.match;
        setMatch((current) => newest(current, next));
      } else if (response.status === 401 || response.status === 404) {
        setLost(matchErrorMessage(payload.error?.code));
      } else if (payload.error?.code === "MOVE_ALREADY_SUBMITTED" || payload.error?.code === "MATCH_NOT_ACTIVE") {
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

  return (
    <section
      aria-label="Online match"
      className="online-card online-match"
      data-testid="online-match"
      data-phase={view.phase}
      data-state-version={match.stateVersion}
    >
      <h2 className="online-subheading online-match__title">Single Round</h2>

      <div className="online-match__arena">
        <PlayerPanel view={view} side="you" />
        <span aria-hidden="true" className="online-match__vs">
          VS
        </span>
        <PlayerPanel view={view} side="opponent" />
      </div>

      {view.phase === "choose" ? (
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

      {view.phase === "waiting" ? (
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
          >
            {RESULT_TEXT[view.outcome]}
          </p>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="online-error" data-testid="match-error">
          {error}
        </p>
      ) : null}

      <Link
        href="/online"
        prefetch={false}
        className={completed ? "primary-button online-match__lobby" : "online-match__leave"}
        data-testid="match-back-to-lobby"
      >
        Back to Online Lobby
      </Link>
    </section>
  );
}
