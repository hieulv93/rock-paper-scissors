import { describe, expect, it } from "vitest";
import type { Move } from "@/features/game/types/domain";
import { getWinnerSeat, toMatchViewModel } from "@/features/online/match-result";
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
