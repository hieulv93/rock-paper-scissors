import { describe, expect, it } from "vitest";
import type { Move } from "@/features/game/types/domain";
import { getOnlineFormatRules, getWinnerSeat, scoreOnlineMatch, toMatchViewModel } from "@/features/online/match-result";
import type { MatchStateView } from "@/features/online/server-api";

// The WS-03 specification §8 table. The database rule (rps_round_winner_seat) is checked against the same nine rows
// in supabase/tests/ws03c_verification.sql (WS03C-1).
const TABLE: Array<[Move, Move, 1 | 2 | null]> = [
  ["rock", "rock", null],
  ["rock", "paper", 2],
  ["rock", "scissors", 1],
  ["paper", "rock", 1],
  ["paper", "paper", null],
  ["paper", "scissors", 2],
  ["scissors", "rock", 2],
  ["scissors", "paper", 1],
  ["scissors", "scissors", null],
];

const base: MatchStateView = {
  matchId: "66666666-7777-4888-9999-aaaaaaaaaaaa",
  sourceType: "private_room",
  roomId: "11111111-2222-4333-8444-555555555555",
  status: "in_progress",
  stateVersion: 1,
  viewerSeat: 1,
  players: [
    { seat: 1, isViewer: true },
    { seat: 2, isViewer: false },
  ],
  viewerMoveSubmitted: false,
  viewerMove: null,
  opponentMoveSubmitted: false,
  moves: null,
  winnerSeat: null,
  createdAt: "2026-12-10T00:00:00Z",
  startedAt: "2026-12-10T00:00:00Z",
  completedAt: null,
};

describe("Online result adapter over the existing RPS rules", () => {
  it.each(TABLE)("seat 1 %s vs seat 2 %s → winner seat %s", (seat1, seat2, winner) => {
    expect(getWinnerSeat(seat1, seat2)).toBe(winner);
  });

  it("is symmetric: swapping seats swaps the winner", () => {
    for (const [seat1, seat2, winner] of TABLE) {
      expect(getWinnerSeat(seat2, seat1)).toBe(winner === null ? null : winner === 1 ? 2 : 1);
    }
  });

  it("rejects invalid moves", () => {
    expect(() => getWinnerSeat("lizard" as Move, "rock")).toThrow("INVALID_MOVE");
  });
});

describe("Online match view model", () => {
  it("choose: nothing submitted, nothing revealed", () => {
    const view = toMatchViewModel(base);
    expect(view).toMatchObject({ phase: "choose", viewerSeat: 1, opponentSeat: 2, viewerMove: null, opponentMove: null, outcome: null });
  });

  it("waiting: shows only the viewer's own move; the opponent's move is never derived before completion", () => {
    const waiting = { ...base, stateVersion: 2, viewerMoveSubmitted: true, viewerMove: "rock" as const, opponentMoveSubmitted: true };
    // Even if a payload carried moves while active, the view must not reveal them.
    const view = toMatchViewModel({ ...waiting, moves: [{ seat: 2, move: "paper" }] });
    expect(view).toMatchObject({ phase: "waiting", viewerMove: "rock", opponentMove: null, opponentSubmitted: true, outcome: null });
  });

  it("uses the locally submitted move only once the server confirms a submission", () => {
    expect(toMatchViewModel(base, "paper").viewerMove).toBeNull();
    expect(toMatchViewModel({ ...base, viewerMoveSubmitted: true }, "paper").viewerMove).toBe("paper");
  });

  it.each([
    [1, 1, "win"],
    [1, 2, "lose"],
    [2, 2, "win"],
    [2, 1, "lose"],
    [1, null, "draw"],
    [2, null, "draw"],
  ] as const)("completed: viewer seat %s with server winner seat %s → %s", (viewerSeat, winnerSeat, outcome) => {
    const view = toMatchViewModel({
      ...base,
      status: "completed",
      viewerSeat,
      viewerMoveSubmitted: true,
      opponentMoveSubmitted: true,
      moves: [
        { seat: 1, move: "rock" },
        { seat: 2, move: "scissors" },
      ],
      winnerSeat,
    });
    expect(view.phase).toBe("completed");
    expect(view.outcome).toBe(outcome);
    expect(view.viewerMove).toBe(viewerSeat === 1 ? "rock" : "scissors");
    expect(view.opponentMove).toBe(viewerSeat === 1 ? "scissors" : "rock");
  });
});

describe("WS-04 Online Best of 3 / Best of 5 rules (PD-01)", () => {
  it("format rules: Single 1 round, Best of 3 first to 2 in at most 3, Best of 5 first to 3 in at most 5", () => {
    expect(getOnlineFormatRules("single")).toEqual({ targetWins: 1, maxRounds: 1 });
    expect(getOnlineFormatRules("best_of_3")).toEqual({ targetWins: 2, maxRounds: 3 });
    expect(getOnlineFormatRules("best_of_5")).toEqual({ targetWins: 3, maxRounds: 5 });
  });

  it("Best of 3: player A (seat 1) wins 2 rounds and the match ends immediately", () => {
    expect(scoreOnlineMatch("best_of_3", [1, 1])).toEqual({ seat1Wins: 2, seat2Wins: 0, draws: 0, roundsPlayed: 2, completed: true, winnerSeat: 1 });
  });

  it("Best of 3: player B (seat 2) wins 2 rounds", () => {
    expect(scoreOnlineMatch("best_of_3", [1, 2, 2])).toMatchObject({ seat1Wins: 1, seat2Wins: 2, roundsPlayed: 3, completed: true, winnerSeat: 2 });
  });

  it("Best of 3: a Draw does not increase either score but uses up a round", () => {
    expect(scoreOnlineMatch("best_of_3", [null])).toEqual({ seat1Wins: 0, seat2Wins: 0, draws: 1, roundsPlayed: 1, completed: false, winnerSeat: null });
    expect(scoreOnlineMatch("best_of_3", [null, 1, 1])).toMatchObject({ seat1Wins: 2, draws: 1, completed: true, winnerSeat: 1 });
  });

  it("Best of 3: nobody reaches 2 wins after round 3 → Match Draw", () => {
    expect(scoreOnlineMatch("best_of_3", [1, null, 2])).toEqual({ seat1Wins: 1, seat2Wins: 1, draws: 1, roundsPlayed: 3, completed: true, winnerSeat: null });
    expect(scoreOnlineMatch("best_of_3", [null, null, 1])).toMatchObject({ seat1Wins: 1, completed: true, winnerSeat: null });
  });

  it("Best of 5: player A wins 3 rounds", () => {
    expect(scoreOnlineMatch("best_of_5", [1, 2, 1, 1])).toMatchObject({ seat1Wins: 3, seat2Wins: 1, roundsPlayed: 4, completed: true, winnerSeat: 1 });
  });

  it("Best of 5: player B wins 3 rounds (3–0 ends after round 3)", () => {
    expect(scoreOnlineMatch("best_of_5", [2, 2, 2])).toMatchObject({ seat2Wins: 3, roundsPlayed: 3, completed: true, winnerSeat: 2 });
  });

  it("Best of 5: Draws do not increase scores; five rounds without 3 wins → Match Draw", () => {
    expect(scoreOnlineMatch("best_of_5", [null, null])).toMatchObject({ seat1Wins: 0, seat2Wins: 0, draws: 2, completed: false });
    expect(scoreOnlineMatch("best_of_5", [1, 2, null, 1, 2])).toEqual({ seat1Wins: 2, seat2Wins: 2, draws: 1, roundsPlayed: 5, completed: true, winnerSeat: null });
  });

  it("no additional rounds are allowed after completion", () => {
    expect(() => scoreOnlineMatch("best_of_3", [1, 1, 2])).toThrow("MATCH_NOT_ACTIVE");
    expect(() => scoreOnlineMatch("best_of_5", [2, 2, 2, 1])).toThrow("MATCH_NOT_ACTIVE");
    expect(() => scoreOnlineMatch("single", [null, 1])).toThrow("MATCH_NOT_ACTIVE");
  });

  it("Single Round is unchanged: one round decides, a Draw round is a Match Draw", () => {
    expect(scoreOnlineMatch("single", [2])).toMatchObject({ completed: true, winnerSeat: 2, roundsPlayed: 1 });
    expect(scoreOnlineMatch("single", [null])).toMatchObject({ completed: true, winnerSeat: null, draws: 1 });
  });

  it("view model: viewer-relative score, round progress and resolved rounds", () => {
    const view = toMatchViewModel({
      ...base,
      viewerSeat: 2,
      matchFormat: "best_of_3",
      targetWins: 2,
      maxRounds: 3,
      currentRound: 2,
      seat1Wins: 1,
      seat2Wins: 0,
      draws: 0,
      rounds: [{ round: 1, winnerSeat: 1, moves: [{ seat: 1, move: "rock" }, { seat: 2, move: "scissors" }] }],
    });
    expect(view).toMatchObject({ format: "best_of_3", multiRound: true, currentRound: 2, maxRounds: 3, viewerWins: 0, opponentWins: 1, opponentMove: null });
    expect(view.lastRound).toEqual({ round: 1, outcome: "lose", viewerMove: "scissors", opponentMove: "rock" });
  });

  it("view model: a payload without WS-04 fields is a Single Round match", () => {
    expect(toMatchViewModel(base)).toMatchObject({ format: "single", multiRound: false, currentRound: 1, maxRounds: 1, targetWins: 1, rounds: [], lastRound: null });
  });
});
