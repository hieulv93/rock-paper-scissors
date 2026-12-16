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

describe("WS-04 Online Best of 3 / Best of 5 rules: Main Rounds + Tie-break", () => {
  it("format rules: Single 1 round, Best of 3 first to 2 in at most 3, Best of 5 first to 3 in at most 5", () => {
    expect(getOnlineFormatRules("single")).toEqual({ targetWins: 1, maxRounds: 1 });
    expect(getOnlineFormatRules("best_of_3")).toEqual({ targetWins: 2, maxRounds: 3 });
    expect(getOnlineFormatRules("best_of_5")).toEqual({ targetWins: 3, maxRounds: 5 });
  });

  it("Best of 3: 2–0 ends the match immediately after round 2", () => {
    expect(scoreOnlineMatch("best_of_3", [1, 1])).toEqual({
      seat1Wins: 2,
      seat2Wins: 0,
      draws: 0,
      roundsPlayed: 2,
      mainRoundsPlayed: 2,
      phase: "main",
      tiebreakRounds: 0,
      tiebreakDraws: 0,
      completed: true,
      winnerSeat: 1,
    });
  });

  it("Best of 3: 2–1 for either seat", () => {
    expect(scoreOnlineMatch("best_of_3", [1, 2, 1])).toMatchObject({ seat1Wins: 2, seat2Wins: 1, roundsPlayed: 3, phase: "main", completed: true, winnerSeat: 1 });
    expect(scoreOnlineMatch("best_of_3", [1, 2, 2])).toMatchObject({ seat1Wins: 1, seat2Wins: 2, roundsPlayed: 3, phase: "main", completed: true, winnerSeat: 2 });
  });

  it("Best of 3: a Draw consumes a Main Round without a win and is never replayed", () => {
    expect(scoreOnlineMatch("best_of_3", [null])).toMatchObject({ seat1Wins: 0, seat2Wins: 0, draws: 1, mainRoundsPlayed: 1, completed: false });
    expect(scoreOnlineMatch("best_of_3", [null, 1, 1])).toMatchObject({ seat1Wins: 2, draws: 1, roundsPlayed: 3, phase: "main", completed: true, winnerSeat: 1 });
  });

  it("Best of 3: three Main Rounds without 2 wins enter Tie-break (1–1–Draw, 1–0 with two Draws, three Draws)", () => {
    for (const rounds of [
      [1, null, 2],
      [null, null, 1],
      [null, null, null],
    ] as const) {
      expect(scoreOnlineMatch("best_of_3", rounds)).toMatchObject({ mainRoundsPlayed: 3, phase: "tiebreak", tiebreakRounds: 0, completed: false, winnerSeat: null });
    }
  });

  it("Best of 3: Draws followed by a Tie-break win decide the match; Main Round counters are unchanged by Tie-break", () => {
    expect(scoreOnlineMatch("best_of_3", [1, null, 2, 2])).toEqual({
      seat1Wins: 1,
      seat2Wins: 1,
      draws: 1,
      roundsPlayed: 4,
      mainRoundsPlayed: 3,
      phase: "tiebreak",
      tiebreakRounds: 1,
      tiebreakDraws: 0,
      completed: true,
      winnerSeat: 2,
    });
  });

  it("Tie-break: consecutive Tie-break Draws continue (no round limit) until the first Tie-break win", () => {
    const draws = Array.from({ length: 12 }, () => null);
    expect(scoreOnlineMatch("best_of_3", [null, null, null, ...draws])).toMatchObject({ phase: "tiebreak", tiebreakRounds: 12, tiebreakDraws: 12, completed: false });
    expect(scoreOnlineMatch("best_of_3", [null, null, null, ...draws, 1])).toMatchObject({
      draws: 3,
      roundsPlayed: 16,
      tiebreakRounds: 13,
      tiebreakDraws: 12,
      completed: true,
      winnerSeat: 1,
    });
  });

  it("Best of 5: 3–0, 3–1 and 3–2 end in the Main Rounds", () => {
    expect(scoreOnlineMatch("best_of_5", [2, 2, 2])).toMatchObject({ seat2Wins: 3, roundsPlayed: 3, phase: "main", completed: true, winnerSeat: 2 });
    expect(scoreOnlineMatch("best_of_5", [1, 2, 1, 1])).toMatchObject({ seat1Wins: 3, seat2Wins: 1, roundsPlayed: 4, phase: "main", completed: true, winnerSeat: 1 });
    expect(scoreOnlineMatch("best_of_5", [1, 2, 1, 2, 1])).toMatchObject({ seat1Wins: 3, seat2Wins: 2, roundsPlayed: 5, phase: "main", completed: true, winnerSeat: 1 });
  });

  it("Best of 5: Draws leading to Tie-break, then Tie-break Draws, then a win", () => {
    expect(scoreOnlineMatch("best_of_5", [1, 2, null, 1, 2])).toMatchObject({ seat1Wins: 2, seat2Wins: 2, draws: 1, phase: "tiebreak", completed: false });
    expect(scoreOnlineMatch("best_of_5", [null, null, null, null, null, null, null, 2])).toMatchObject({
      draws: 5,
      mainRoundsPlayed: 5,
      tiebreakRounds: 3,
      tiebreakDraws: 2,
      completed: true,
      winnerSeat: 2,
    });
  });

  it("reaching the target in the Main Rounds never enters Tie-break, even with Main Rounds left or on the last one", () => {
    expect(scoreOnlineMatch("best_of_5", [1, 1, 1])).toMatchObject({ phase: "main", tiebreakRounds: 0, completed: true, winnerSeat: 1 });
    expect(scoreOnlineMatch("best_of_3", [2, null, 2])).toMatchObject({ phase: "main", tiebreakRounds: 0, completed: true, winnerSeat: 2 });
  });

  it("Best of 3 / Best of 5 never end as a Match Draw", () => {
    const cases: Array<["best_of_3" | "best_of_5", Array<1 | 2 | null>]> = [
      ["best_of_3", [null, null, null, null, null, 1]],
      ["best_of_3", [1, 2, null, 2]],
      ["best_of_5", [1, 2, null, 1, 2, null, 1]],
      ["best_of_5", [null, null, null, null, null, 2]],
    ];
    for (const [format, rounds] of cases) {
      expect(scoreOnlineMatch(format, rounds)).toMatchObject({ completed: true, phase: "tiebreak", winnerSeat: rounds.at(-1) });
    }
  });

  it("no additional rounds are allowed after completion (also after a Tie-break win)", () => {
    expect(() => scoreOnlineMatch("best_of_3", [1, 1, 2])).toThrow("MATCH_NOT_ACTIVE");
    expect(() => scoreOnlineMatch("best_of_5", [2, 2, 2, 1])).toThrow("MATCH_NOT_ACTIVE");
    expect(() => scoreOnlineMatch("best_of_3", [null, null, null, 1, 2])).toThrow("MATCH_NOT_ACTIVE");
    expect(() => scoreOnlineMatch("single", [null, 1])).toThrow("MATCH_NOT_ACTIVE");
  });

  it("Single Round is unchanged: one round decides, a Draw round is a Match Draw, no Tie-break", () => {
    expect(scoreOnlineMatch("single", [2])).toMatchObject({ completed: true, winnerSeat: 2, roundsPlayed: 1, phase: "main" });
    expect(scoreOnlineMatch("single", [null])).toMatchObject({ completed: true, winnerSeat: null, draws: 1, phase: "main", tiebreakRounds: 0 });
  });

  it("view model: viewer-relative score, round progress and resolved rounds", () => {
    const view = toMatchViewModel({
      ...base,
      viewerSeat: 2,
      matchFormat: "best_of_3",
      targetWins: 2,
      maxRounds: 3,
      currentRound: 2,
      phase: "main",
      seat1Wins: 1,
      seat2Wins: 0,
      draws: 0,
      rounds: [{ round: 1, roundType: "main", typeRound: 1, winnerSeat: 1, moves: [{ seat: 1, move: "rock" }, { seat: 2, move: "scissors" }] }],
    });
    expect(view).toMatchObject({ format: "best_of_3", multiRound: true, currentRound: 2, maxRounds: 3, stage: "main", tiebreakRound: null, viewerWins: 0, opponentWins: 1, opponentMove: null });
    expect(view.lastRound).toEqual({ round: 1, type: "main", typeRound: 1, outcome: "lose", viewerMove: "scissors", opponentMove: "rock", timedOut: null });
  });

  it("view model: Tie-break stage, Tie-break round number and round identities from the server", () => {
    const view = toMatchViewModel({
      ...base,
      matchFormat: "best_of_3",
      targetWins: 2,
      maxRounds: 3,
      currentRound: 5,
      phase: "tiebreak",
      mainRoundsPlayed: 3,
      tiebreakRound: 2,
      tiebreakDraws: 1,
      seat1Wins: 1,
      seat2Wins: 1,
      draws: 1,
      rounds: [
        { round: 1, roundType: "main", typeRound: 1, winnerSeat: 1, moves: [] },
        { round: 2, roundType: "main", typeRound: 2, winnerSeat: 2, moves: [] },
        { round: 3, roundType: "main", typeRound: 3, winnerSeat: null, moves: [] },
        { round: 4, roundType: "tiebreak", typeRound: 1, winnerSeat: null, moves: [] },
      ],
    });
    expect(view).toMatchObject({ stage: "tiebreak", mainRoundsPlayed: 3, tiebreakRound: 2, tiebreakDraws: 1, viewerWins: 1, opponentWins: 1, draws: 1 });
    expect(view.rounds.map((round) => [round.round, round.type, round.typeRound])).toEqual([
      [1, "main", 1],
      [2, "main", 2],
      [3, "main", 3],
      [4, "tiebreak", 1],
    ]);
  });

  it("view model: without the type fields, rounds after the Main Rounds are Tie-break rounds", () => {
    const view = toMatchViewModel({
      ...base,
      matchFormat: "best_of_5",
      maxRounds: 5,
      currentRound: 7,
      rounds: [5, 6].map((round) => ({ round, winnerSeat: null, moves: [] })),
    });
    expect(view).toMatchObject({ stage: "tiebreak", tiebreakRound: 2 });
    expect(view.rounds.map((round) => [round.type, round.typeRound])).toEqual([
      ["main", 5],
      ["tiebreak", 1],
    ]);
  });

  it("view model: Tie-break round numbers beyond 32767 (bigint in the database) are handled as plain numbers", () => {
    const view = toMatchViewModel({
      ...base,
      matchFormat: "best_of_3",
      maxRounds: 3,
      currentRound: 40001,
      phase: "tiebreak",
      tiebreakRound: 39998,
      rounds: [{ round: 40000, winnerSeat: null, moves: [] }],
    });
    expect(view).toMatchObject({ currentRound: 40001, stage: "tiebreak", tiebreakRound: 39998 });
    expect(view.lastRound).toMatchObject({ round: 40000, type: "tiebreak", typeRound: 39997 });
  });

  it("view model: a completed match decided in Tie-break shows the Tie-break winner", () => {
    const view = toMatchViewModel({
      ...base,
      status: "completed",
      matchFormat: "best_of_5",
      maxRounds: 5,
      currentRound: 6,
      phase: "tiebreak",
      tiebreakRound: 1,
      seat1Wins: 2,
      seat2Wins: 2,
      draws: 1,
      winnerSeat: 2,
      moves: [{ seat: 1, move: "rock" }, { seat: 2, move: "paper" }],
    });
    expect(view).toMatchObject({ phase: "completed", stage: "tiebreak", tiebreakRound: 1, outcome: "lose", viewerWins: 2, opponentWins: 2 });
  });

  it("view model: a payload without WS-04 fields is a Single Round match", () => {
    expect(toMatchViewModel(base)).toMatchObject({ format: "single", multiRound: false, currentRound: 1, maxRounds: 1, targetWins: 1, stage: "main", tiebreakRound: null, rounds: [], lastRound: null });
  });
});

describe("WS-06 forfeit in the match view model", () => {
  const done = (overrides: Partial<MatchStateView>): MatchStateView => ({
    ...base,
    status: "completed",
    viewerMoveSubmitted: true,
    viewerMove: "rock",
    moves: null,
    winnerSeat: 2,
    completedAt: "2026-12-10T00:01:00Z",
    ...overrides,
  });

  it("reports the leaving seat and whether the viewer left; the outcome stays the server's winnerSeat", () => {
    const left = toMatchViewModel(done({ endReason: "forfeit", forfeitedSeat: 1 }));
    expect(left.forfeit).toEqual({ leaverSeat: 1, byViewer: true });
    expect(left.outcome).toBe("lose");
    expect(left.opponentMove).toBeNull();
    const stayed = toMatchViewModel(done({ viewerSeat: 2, endReason: "forfeit", forfeitedSeat: 1 }));
    expect(stayed.forfeit).toEqual({ leaverSeat: 1, byViewer: false });
    expect(stayed.outcome).toBe("win");
  });

  it("is null for a normal result, an active match, or a payload from before WS-06", () => {
    expect(toMatchViewModel(done({ endReason: "normal", forfeitedSeat: null })).forfeit).toBeNull();
    expect(toMatchViewModel(done({})).forfeit).toBeNull();
    expect(toMatchViewModel({ ...base, endReason: "forfeit", forfeitedSeat: 1 }).forfeit).toBeNull();
  });
});
