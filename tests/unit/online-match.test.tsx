import { Activity, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { OnlineMatch } from "@/features/online/components/online-match";
import { RoomView } from "@/features/online/components/room-view";
import type { MatchStateView, RematchStateView, RoomStateView } from "@/features/online/server-api";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
// Stand-in for the App Router Link, which only loads inside Next.js: a click calls onNavigate, then navigates unless
// prevented (plain navigation is recorded as "link").
vi.mock("next/link", () => ({
  default: ({ onNavigate, prefetch, ...props }: ComponentProps<"a"> & {
    prefetch?: boolean;
    onNavigate?: (event: { preventDefault: () => void }) => void;
  }) => (
    <a
      {...props}
      data-prefetch={String(prefetch)}
      onClick={(event) => {
        event.preventDefault();
        let prevented = false;
        onNavigate?.({ preventDefault: () => (prevented = true) });
        if (!prevented) nav.push(props.href, "link");
      }}
    />
  ),
}));

const MATCH_ID = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const ROOM_ID = "11111111-2222-4333-8444-555555555555";

function state(overrides: Partial<MatchStateView> = {}): MatchStateView {
  return {
    matchId: MATCH_ID,
    sourceType: "private_room",
    roomId: ROOM_ID,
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
    ...overrides,
  };
}

const waiting = state({ stateVersion: 2, viewerMoveSubmitted: true, viewerMove: "rock" });
const completed = (winnerSeat: 1 | 2 | null, viewerSeat: 1 | 2 = 1) =>
  state({
    status: "completed",
    stateVersion: 3,
    viewerSeat,
    viewerMoveSubmitted: true,
    viewerMove: viewerSeat === 1 ? "rock" : "paper",
    opponentMoveSubmitted: true,
    moves: [
      { seat: 1, move: "rock" },
      { seat: 2, move: "paper" },
    ],
    winnerSeat,
    completedAt: "2026-12-10T00:01:00Z",
  });

const NEW_MATCH_ID = "99999999-8888-4777-8666-555555555555";
const REQUEST_ID = "77777777-8888-4999-8aaa-bbbbbbbbbbbb";

function rematchState(overrides: Partial<RematchStateView> = {}): RematchStateView {
  return {
    sourceMatchId: MATCH_ID,
    requestId: null,
    status: "none",
    requestedByViewer: null,
    newMatchId: null,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** "Back to Computer Mode" (the /online layout's footer) belongs to the Lobby only. */
const hidesFooter = () =>
  screen.queryByTestId("no-footer-page-style")?.textContent === ".online-page > .online-footer { display: none; }";

const handSources = (testId: string) =>
  Array.from(screen.getByTestId(testId).querySelectorAll("img")).map((img) => img.getAttribute("src"));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
});

afterEach(() => {
  cleanup();
  nav.push.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("WS-03D Online match", () => {
  it("submits only the chosen move, locks it and waits without revealing the opponent", async () => {
    const fetchMock = vi.fn(async () => json({ match: waiting }));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={state()} />);

    expect(within(screen.getByTestId("match-player-you")).getByText("P1")).toBeInTheDocument();
    expect(within(screen.getByTestId("match-player-opponent")).getByText("P2")).toBeInTheDocument();
    expect(screen.getByTestId("match-opponent-status")).toHaveTextContent("Choosing…");

    fireEvent.click(screen.getByRole("button", { name: "Play Rock" }));
    await tick(0);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`/api/online/matches/${MATCH_ID}/moves`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ move: "rock" });

    expect(screen.getByTestId("match-waiting")).toHaveTextContent("Waiting for opponent…");
    expect(screen.queryByRole("group", { name: "Choose your move" })).toBeNull();
    expect(screen.getByTestId("match-you-status")).toHaveTextContent("Rock locked");
    expect(handSources("match-player-you")).toEqual(["/images/quick-play/hands/player-rock.svg"]);
    // Opponent: no hand artwork, only a hidden placeholder.
    expect(handSources("match-player-opponent")).toEqual([]);
  });

  it("shows the opponent as locked in without any move value", () => {
    vi.stubGlobal("fetch", vi.fn());
    render(<OnlineMatch initialMatch={state({ stateVersion: 2, opponentMoveSubmitted: true })} />);
    expect(screen.getByTestId("match-opponent-status")).toHaveTextContent("Locked in");
    expect(screen.getByTestId("match-player-opponent")).not.toHaveTextContent(/rock|paper|scissors/i);
    expect(handSources("match-player-opponent")).toEqual([]);
  });

  it("polls, ignores stale responses, reveals the server result once completed and then stops polling", async () => {
    const responses = [json({ match: state({ stateVersion: 1 }) }), json({ match: completed(2) })];
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () => responses.shift() ?? json({ match: completed(2) }));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={waiting} />);

    await tick(2500);
    expect(fetchMock).toHaveBeenCalledWith(`/api/online/matches/${MATCH_ID}`, { cache: "no-store" });
    expect(screen.getByTestId("online-match")).toHaveAttribute("data-phase", "waiting");

    await tick(2500);
    const result = screen.getByTestId("match-result");
    expect(result).toHaveAttribute("data-outcome", "lose");
    expect(result).toHaveTextContent("YOU LOSE");
    expect(handSources("match-player-you")).toEqual(["/images/quick-play/hands/player-rock.svg"]);
    expect(handSources("match-player-opponent")).toEqual(["/images/quick-play/hands/computer-paper.svg"]);
    expect(screen.getByTestId("match-player-opponent")).toHaveClass("is-winner");
    expect(screen.getByTestId("match-back-to-lobby")).toHaveAttribute("href", "/online");

    // Match polling stops; only the WS-05 rematch state is polled on the result screen.
    const matchCalls = () => fetchMock.mock.calls.filter(([url]) => url === `/api/online/matches/${MATCH_ID}`).length;
    const calls = matchCalls();
    await tick(10_000);
    expect(matchCalls()).toBe(calls);
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes("/moves"))).toBe(true);
  });

  it.each([
    [1, 1, "win", "YOU WIN!"],
    [null, 1, "draw", "DRAW!"],
    [2, 2, "win", "YOU WIN!"],
    [1, 2, "lose", "YOU LOSE"],
  ] as const)("shows the server winner seat %s to viewer seat %s as %s", (winnerSeat, viewerSeat, outcome, text) => {
    vi.stubGlobal("fetch", vi.fn());
    render(<OnlineMatch initialMatch={completed(winnerSeat, viewerSeat)} />);
    expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", outcome);
    expect(screen.getByTestId("match-result")).toHaveTextContent(text);
    // Outcome colour (green / bright red / orange) comes from this class.
    expect(screen.getByTestId("match-result")).toHaveClass("online-match__result-label", `online-match__result-label--${outcome}`);
    expect(screen.getByTestId("match-back-to-lobby")).toHaveClass("online-action--nav");
    expect(screen.queryByRole("group", { name: "Choose your move" })).toBeNull();
  });

  it("keeps the last state through network errors while polling", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError("offline");
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={waiting} />);
    await tick(7500);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId("match-waiting")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stops and hides the match when access is lost", async () => {
    const fetchMock = vi.fn(async () => json({ error: { code: "MATCH_NOT_FOUND" } }, 404));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={waiting} />);
    await tick(2500);
    expect(screen.getByTestId("match-unavailable")).toHaveTextContent("Match not found.");
    await tick(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("lets the player safely retry after a network failure while submitting", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(json({ match: waiting }));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={state()} />);

    fireEvent.click(screen.getByRole("button", { name: "Play Rock" }));
    await tick(0);
    expect(screen.getByRole("alert")).toHaveTextContent("Connection problem");
    expect(screen.getByRole("button", { name: "Play Rock" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Play Rock" }));
    await tick(0);
    expect(screen.getByTestId("match-waiting")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("shows the persisted state when a move was already locked elsewhere", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ error: { code: "MOVE_ALREADY_SUBMITTED" } }, 409))
      .mockResolvedValueOnce(json({ match: { ...waiting, viewerMove: "paper" } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={state()} />);

    fireEvent.click(screen.getByRole("button", { name: "Play Rock" }));
    await tick(0);
    expect(fetchMock.mock.calls[1]).toEqual([`/api/online/matches/${MATCH_ID}`, { cache: "no-store" }]);
    expect(screen.getByTestId("match-you-status")).toHaveTextContent("Paper locked");
  });
});

describe("Back to Computer Mode outside the Lobby", () => {
  const roomIn = (status: RoomStateView["status"]): RoomStateView => ({
    roomId: ROOM_ID,
    joinCode: "ABCD2345",
    status,
    stateVersion: 1,
    matchFormat: "single",
    createdAt: "2026-12-10T00:00:00Z",
    updatedAt: "2026-12-10T00:00:00Z",
    closedAt: status === "closed" ? "2026-12-10T00:01:00Z" : null,
    closedBySeat: status === "closed" ? 2 : null,
    viewerSeat: 1,
    members: [{ seat: 1, isViewer: true, joinedAt: "2026-12-10T00:00:00Z" }],
  });

  it("is hidden in a waiting and in a closed room, which keep their own way out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ match: null })));
    render(<RoomView initialRoom={roomIn("waiting")} />);
    expect(hidesFooter()).toBe(true);
    // Two different ways out: plain navigation keeps the room, only Leave room ends it.
    const back = screen.getByRole("link", { name: "Back to Lobby" });
    expect(back).toHaveAttribute("href", "/online");
    expect(back).toHaveClass("online-action--nav");
    expect(screen.getByRole("button", { name: "Leave room" })).toHaveClass("online-action--danger");
    expect(screen.getByTestId("room-rejoin-hint")).toHaveTextContent(
      "You can return to the Lobby and rejoin this room using its Room Code.",
    );
    fireEvent.click(back);
    await tick(0);
    expect(nav.push.mock.calls).toEqual([["/online", "link"]]);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    cleanup();
    render(<RoomView initialRoom={roomIn("closed")} />);
    expect(hidesFooter()).toBe(true);
    expect(screen.getByTestId("room-back-to-lobby")).toHaveAttribute("href", "/online");
    await tick(0);
  });

  it("is hidden on an error too, which leads back to the Lobby", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: { code: "ROOM_NOT_FOUND" } }, 404)));
    render(<RoomView initialRoom={roomIn("waiting")} />);
    await tick(3000);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.getByRole("link", { name: "Back to Lobby" })).toHaveAttribute("href", "/online");
    expect(hidesFooter()).toBe(true);
  });
});

describe("WS-03D Private Room → match", () => {
  const room = (status: RoomStateView["status"]): RoomStateView => ({
    roomId: ROOM_ID,
    joinCode: "ABCD2345",
    status,
    stateVersion: status === "full" ? 2 : 1,
    createdAt: "2026-12-10T00:00:00Z",
    updatedAt: "2026-12-10T00:00:00Z",
    viewerSeat: 1,
    members:
      status === "full"
        ? [
            { seat: 1, isViewer: true, joinedAt: "2026-12-10T00:00:00Z" },
            { seat: 2, isViewer: false, joinedAt: "2026-12-10T00:00:00Z" },
          ]
        : [{ seat: 1, isViewer: true, joinedAt: "2026-12-10T00:00:00Z" }],
  });

  it("full room without a match: recovers first, then starts the match once and opens it", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? json({ match: state() }) : json({ match: null }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomView initialRoom={room("full")} />);
    await tick(0);

    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
      [`/api/online/rooms/${ROOM_ID}/match`, "GET"],
      [`/api/online/rooms/${ROOM_ID}/match`, "POST"],
    ]);
    expect(screen.getByTestId("online-match")).toHaveAttribute("data-phase", "choose");
    expect(screen.queryByText(/not part of this work package/i)).toBeNull();
  });

  it("full room with an existing match: opens it without starting another", async () => {
    const fetchMock = vi.fn(async () => json({ match: waiting }));
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomView initialRoom={room("full")} />);
    await tick(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("match-waiting")).toBeInTheDocument();
  });

  it("re-entry after the result: shows the completed match and never starts a new one", async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => json({ rematch: rematchState() }));
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomView initialRoom={room("full")} initialMatch={completed(1)} />);
    await tick(10_000);
    expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", "win");
    // WS-05: only the rematch state is read; nothing is started or requested.
    expect(fetchMock).toHaveBeenCalled();
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe(`/api/online/matches/${MATCH_ID}/rematch`);
      expect(init?.method ?? "GET").toBe("GET");
    }
    expect(screen.getByTestId("rematch-request")).toBeEnabled();
  });

  it("waiting room: no match request until the opponent joins", async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () => json({ room: room("waiting") }));
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomView initialRoom={room("waiting")} />);
    await tick(3000);
    // Once a second, so that both players see the Get Ready countdown; only the room is read.
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(Array(3).fill(`/api/online/rooms/${ROOM_ID}`));
    expect(screen.getByTestId("room-match-status")).toHaveTextContent("Share the room code");
  });
});

describe("WS-04 Best of 3 / Best of 5 match UI", () => {
  const bo3 = (overrides: Partial<MatchStateView> = {}): MatchStateView =>
    state({ matchFormat: "best_of_3", targetWins: 2, maxRounds: 3, currentRound: 1, seat1Wins: 0, seat2Wins: 0, draws: 0, rounds: [], ...overrides });
  const round1 = { round: 1, winnerSeat: 1 as const, moves: [{ seat: 1 as const, move: "rock" as const }, { seat: 2 as const, move: "scissors" as const }] };

  it("shows the format, round progress and score, and submits the move with its round number", async () => {
    const fetchMock = vi.fn(async () => json({ match: bo3({ currentRound: 2, stateVersion: 4, seat1Wins: 1, rounds: [round1], viewerMoveSubmitted: true, viewerMove: "paper" }) }));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={bo3({ currentRound: 2, stateVersion: 3, seat1Wins: 1, rounds: [round1] })} />);

    expect(screen.getByRole("heading", { level: 2, name: "Best of 3" })).toBeInTheDocument();
    expect(screen.getByTestId("match-round")).toHaveTextContent("Round 2 of 3");
    expect(screen.getByTestId("match-score")).toHaveAccessibleName("Score: you 1, opponent 0");
    // A round resolved before this view opened is not presented again (refresh / re-entry).
    expect(screen.queryByTestId("round-result")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Play Paper" }));
    await tick(0);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ move: "paper", round: 2 });
    expect(screen.getByTestId("match-waiting")).toBeInTheDocument();
    // The opponent's current-round move is never shown before the round resolves.
    expect(handSources("match-player-opponent")).toEqual([]);
  });

  it("presents a round resolved while watching, then continues with Next round", async () => {
    const fetchMock = vi.fn(async () =>
      json({ match: bo3({ currentRound: 2, stateVersion: 3, seat1Wins: 1, rounds: [round1], opponentMoveSubmitted: false }) }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={bo3({ stateVersion: 2, viewerMoveSubmitted: true, viewerMove: "rock" })} />);

    await tick(2500);
    const result = screen.getByTestId("round-result");
    expect(result).toHaveAttribute("data-outcome", "win");
    expect(result).toHaveTextContent("Round 1 · YOU WIN!");
    expect(screen.getByTestId("match-round")).toHaveTextContent("Round 1 of 3");
    expect(handSources("match-player-you")).toEqual(["/images/quick-play/hands/player-rock.svg"]);
    expect(handSources("match-player-opponent")).toEqual(["/images/quick-play/hands/computer-scissors.svg"]);
    expect(screen.getByTestId("match-player-you")).toHaveClass("is-winner");
    expect(screen.queryByRole("group", { name: "Choose your move" })).toBeNull();

    fireEvent.click(screen.getByTestId("match-next-round"));
    expect(screen.queryByTestId("round-result")).toBeNull();
    expect(screen.getByTestId("match-round")).toHaveTextContent("Round 2 of 3");
    expect(screen.getByRole("group", { name: "Choose your move" })).toBeInTheDocument();
    expect(handSources("match-player-opponent")).toEqual([]);
    expect(screen.getByTestId("online-match")).toHaveAttribute("data-phase", "choose");
  });

  it("shows the final result, final score and round history once the match is completed", () => {
    vi.stubGlobal("fetch", vi.fn());
    const round2 = { round: 2, winnerSeat: null, moves: [{ seat: 1 as const, move: "paper" as const }, { seat: 2 as const, move: "paper" as const }] };
    const round3 = { round: 3, winnerSeat: 1 as const, moves: [{ seat: 1 as const, move: "scissors" as const }, { seat: 2 as const, move: "paper" as const }] };
    render(
      <OnlineMatch
        initialMatch={bo3({
          status: "completed",
          currentRound: 3,
          stateVersion: 7,
          seat1Wins: 2,
          draws: 1,
          winnerSeat: 1,
          rounds: [round1, round2, round3],
          viewerMoveSubmitted: true,
          viewerMove: "scissors",
          opponentMoveSubmitted: true,
          moves: round3.moves,
          completedAt: "2026-12-11T00:05:00Z",
        })}
      />,
    );
    expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", "win");
    expect(screen.getByTestId("match-round")).toHaveTextContent("Final score");
    expect(screen.getByTestId("match-score")).toHaveAccessibleName("Score: you 2, opponent 0");
    const history = within(screen.getByTestId("match-history")).getAllByRole("listitem");
    expect(history.map((item) => item.getAttribute("data-outcome"))).toEqual(["win", "draw", "win"]);
    expect(history[1]).toHaveTextContent("Round 2Paper vs PaperDraw");
    expect(screen.queryByRole("group", { name: "Choose your move" })).toBeNull();
    expect(screen.getByTestId("match-back-to-lobby")).toHaveClass("online-action--nav");
  });

  describe("Tie-break", () => {
    type Round = NonNullable<MatchStateView["rounds"]>[number];
    const round = (n: number, type: "main" | "tiebreak", typeRound: number, winnerSeat: 1 | 2 | null, seat1: "rock" | "paper" | "scissors", seat2: "rock" | "paper" | "scissors"): Round => ({
      round: n,
      roundType: type,
      typeRound,
      winnerSeat,
      moves: [{ seat: 1, move: seat1 }, { seat: 2, move: seat2 }],
    });
    const r1 = round(1, "main", 1, 1, "rock", "scissors");
    const r2 = round(2, "main", 2, 2, "scissors", "rock");
    const r3 = round(3, "main", 3, null, "rock", "rock");
    const t1 = round(4, "tiebreak", 1, null, "paper", "paper");
    const t2 = round(5, "tiebreak", 2, 1, "rock", "scissors");
    const inTiebreak = (overrides: Partial<MatchStateView> = {}) =>
      bo3({ currentRound: 4, phase: "tiebreak", tiebreakRound: 1, tiebreakDraws: 0, mainRoundsPlayed: 3, seat1Wins: 1, seat2Wins: 1, draws: 1, rounds: [r1, r2, r3], ...overrides });

    it("enters Tie-break after the last Main Round without a winner and sends the Tie-break move with its round number", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(json({ match: inTiebreak({ stateVersion: 8 }) }))
        .mockResolvedValueOnce(json({ match: inTiebreak({ stateVersion: 9, viewerMoveSubmitted: true, viewerMove: "rock" }) }));
      vi.stubGlobal("fetch", fetchMock);
      render(
        <OnlineMatch
          initialMatch={bo3({ currentRound: 3, stateVersion: 7, seat1Wins: 1, seat2Wins: 1, rounds: [r1, r2], viewerMoveSubmitted: true, viewerMove: "rock" })}
        />,
      );

      await tick(2500);
      const result = screen.getByTestId("round-result");
      expect(result).toHaveAttribute("data-type", "main");
      expect(result).toHaveTextContent("Round 3 · DRAW!");
      expect(screen.getByTestId("tiebreak-notice")).toHaveTextContent("Tie-break! The first round win takes the match.");
      expect(screen.getByTestId("match-round")).toHaveTextContent("Round 3 of 3");
      expect(screen.queryByTestId("match-tiebreak")).toBeNull();
      expect(screen.getByTestId("match-score")).toHaveAccessibleName("Score: you 1, opponent 1");

      fireEvent.click(screen.getByTestId("match-next-round"));
      expect(screen.getByTestId("online-match")).toHaveAttribute("data-stage", "tiebreak");
      expect(screen.getByTestId("match-round")).toHaveTextContent("Main rounds 3 of 3");
      expect(screen.getByTestId("match-tiebreak")).toHaveTextContent("Tie-break · Round 1");
      expect(handSources("match-player-opponent")).toEqual([]);

      fireEvent.click(screen.getByRole("button", { name: "Play Rock" }));
      await tick(0);
      const [, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
      expect(JSON.parse(String(init.body))).toEqual({ move: "rock", round: 4 });
      expect(screen.getByTestId("match-waiting")).toBeInTheDocument();
    });

    it("presents a Tie-break Draw as Tie-break 1 and continues with Tie-break round 2", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => json({ match: inTiebreak({ stateVersion: 11, currentRound: 5, tiebreakRound: 2, tiebreakDraws: 1, rounds: [r1, r2, r3, t1] }) })),
      );
      render(<OnlineMatch initialMatch={inTiebreak({ stateVersion: 10, viewerMoveSubmitted: true, viewerMove: "paper" })} />);

      await tick(2500);
      const result = screen.getByTestId("round-result");
      expect(result).toHaveAttribute("data-type", "tiebreak");
      expect(result).toHaveTextContent("Tie-break 1 · DRAW!");
      expect(screen.getByTestId("tiebreak-notice")).toHaveTextContent("Tie-break continues. The first round win takes the match.");
      expect(screen.getByTestId("match-tiebreak")).toHaveTextContent("Tie-break · Round 1");
      // Main Round progress and score are unchanged by the Tie-break Draw.
      expect(screen.getByTestId("match-round")).toHaveTextContent("Main rounds 3 of 3");
      expect(screen.getByTestId("match-score")).toHaveAccessibleName("Score: you 1, opponent 1");

      fireEvent.click(screen.getByTestId("match-next-round"));
      expect(screen.getByTestId("match-tiebreak")).toHaveTextContent("Tie-break · Round 2");
      expect(screen.getByRole("group", { name: "Choose your move" })).toBeInTheDocument();
    });

    it("re-entry during Tie-break opens the current Tie-break round without replaying resolved rounds", () => {
      vi.stubGlobal("fetch", vi.fn());
      render(<OnlineMatch initialMatch={inTiebreak({ stateVersion: 11, currentRound: 5, tiebreakRound: 2, tiebreakDraws: 1, rounds: [r1, r2, r3, t1] })} />);
      expect(screen.queryByTestId("round-result")).toBeNull();
      expect(screen.getByTestId("match-tiebreak")).toHaveTextContent("Tie-break · Round 2");
      expect(screen.getByTestId("match-round")).toHaveTextContent("Main rounds 3 of 3");
      expect(screen.getByRole("group", { name: "Choose your move" })).toBeInTheDocument();
    });

    it("shows the Tie-break winner, Main Round score and a history that separates Main Rounds and Tie-break; never a Match Draw", () => {
      vi.stubGlobal("fetch", vi.fn());
      render(
        <OnlineMatch
          initialMatch={inTiebreak({
            status: "completed",
            stateVersion: 13,
            currentRound: 5,
            tiebreakRound: 2,
            tiebreakDraws: 1,
            winnerSeat: 1,
            rounds: [r1, r2, r3, t1, t2],
            viewerMoveSubmitted: true,
            viewerMove: "rock",
            opponentMoveSubmitted: true,
            moves: t2.moves,
            completedAt: "2026-12-11T00:09:00Z",
          })}
        />,
      );
      expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", "win");
      expect(screen.getByTestId("match-result")).toHaveTextContent("YOU WIN!");
      expect(screen.getByTestId("match-round")).toHaveTextContent("Final score");
      expect(screen.getByTestId("match-score")).toHaveAccessibleName("Score: you 1, opponent 1");
      expect(screen.getByTestId("match-tiebreak")).toHaveTextContent("Decided in Tie-break · Round 2");
      const history = within(screen.getByTestId("match-history")).getAllByRole("listitem");
      expect(history.map((item) => item.getAttribute("data-type"))).toEqual(["main", "main", "main", "tiebreak", "tiebreak"]);
      expect(history.map((item) => item.querySelector(".online-match__history-round")?.textContent)).toEqual([
        "Round 1",
        "Round 2",
        "Round 3",
        "Tie-break 1",
        "Tie-break 2",
      ]);
      expect(history[4]).toHaveTextContent("Tie-break 2Rock vs ScissorsYou win");
      expect(screen.queryByText("DRAW!")).toBeNull();
      expect(screen.getByTestId("match-back-to-lobby")).toHaveClass("online-action--nav");
    });

    it("a match won in the Main Rounds shows no Tie-break badge", () => {
      vi.stubGlobal("fetch", vi.fn());
      render(
        <OnlineMatch
          initialMatch={bo3({ status: "completed", currentRound: 2, phase: "main", seat1Wins: 2, winnerSeat: 1, rounds: [r1, round(2, "main", 2, 1, "paper", "rock")], moves: [{ seat: 1, move: "paper" }, { seat: 2, move: "rock" }] })}
        />,
      );
      expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", "win");
      expect(screen.queryByTestId("match-tiebreak")).toBeNull();
    });
  });

  it("refreshes instead of erroring when the round has already moved on", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ error: { code: "ROUND_NOT_ACTIVE" } }, 409))
      .mockResolvedValueOnce(json({ match: bo3({ currentRound: 2, stateVersion: 3, seat1Wins: 1, rounds: [round1] }) }));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={bo3()} />);
    fireEvent.click(screen.getByRole("button", { name: "Play Rock" }));
    await tick(0);
    expect(fetchMock.mock.calls[1]).toEqual([`/api/online/matches/${MATCH_ID}`, { cache: "no-store" }]);
    expect(screen.queryByTestId("match-error")).toBeNull();
  });

  it("keeps Single Round unchanged: no progress line, no round number in the request", async () => {
    const fetchMock = vi.fn(async () => json({ match: waiting }));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={state()} />);
    expect(screen.getByRole("heading", { level: 2, name: "Single Round" })).toBeInTheDocument();
    expect(screen.queryByTestId("match-progress")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Play Rock" }));
    await tick(0);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ move: "rock" });
  });
});

describe("WS-05 Rematch", () => {
  const rematchUrl = `/api/online/matches/${MATCH_ID}/rematch`;
  const newMatch = state({ matchId: NEW_MATCH_ID, stateVersion: 1 });
  const pendingMine = rematchState({ requestId: REQUEST_ID, status: "pending", requestedByViewer: true });
  const pendingTheirs = rematchState({ requestId: REQUEST_ID, status: "pending", requestedByViewer: false });

  /** A fake server: GET returns `current.rematch`; POST answers with `post(body)`; the new match is readable. */
  function server(initial: RematchStateView, post?: (body: Record<string, unknown>) => Response) {
    const current = { rematch: initial };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === rematchUrl && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        return post ? post(body) : json({ rematch: current.rematch });
      }
      if (url === rematchUrl) return json({ rematch: current.rematch });
      if (url === `/api/online/matches/${NEW_MATCH_ID}`) return json({ match: newMatch });
      return json({ match: completed(1) });
    });
    vi.stubGlobal("fetch", fetchMock);
    const posts = () =>
      fetchMock.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => JSON.parse(String(init?.body)));
    return { current, fetchMock, posts };
  }

  it("is only offered on the completed result screen, next to Back to Lobby", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ match: waiting })));
    const { unmount } = render(<OnlineMatch initialMatch={waiting} />);
    expect(screen.queryByTestId("rematch")).toBeNull();
    unmount();

    server(rematchState());
    render(<OnlineMatch initialMatch={completed(1)} />);
    // Disabled until the server state is known, then REMATCH.
    expect(screen.getByTestId("rematch-request")).toBeDisabled();
    await tick(0);
    const panel = screen.getByTestId("rematch");
    expect(panel).toHaveAttribute("data-status", "none");
    expect(within(panel).getByTestId("rematch-request")).toBeEnabled();
    expect(within(panel).getByTestId("rematch-request")).toHaveTextContent(/rematch/i);
    expect(within(panel).getByTestId("match-back-to-lobby")).toHaveAttribute("href", "/online");
    expect(screen.queryByTestId("rematch-message")).toBeNull();
  });

  it("requester: REMATCH sends only the action, then waits with CANCEL; cancelling returns to REMATCH", async () => {
    const { current, posts } = server(rematchState(), (body) => {
      current.rematch = body.action === "request" ? pendingMine : rematchState({ requestId: REQUEST_ID, status: "cancelled", requestedByViewer: true });
      return json({ rematch: current.rematch });
    });
    render(<OnlineMatch initialMatch={completed(1)} />);
    await tick(0);

    fireEvent.click(screen.getByTestId("rematch-request"));
    await tick(0);
    expect(posts()).toEqual([{ action: "request" }]);
    expect(screen.getByTestId("rematch")).toHaveAttribute("data-status", "pending");
    expect(screen.getByTestId("rematch-message")).toHaveTextContent("Waiting for opponent…");
    expect(screen.queryByTestId("rematch-accept")).toBeNull();
    expect(screen.queryByTestId("rematch-request")).toBeNull();

    fireEvent.click(screen.getByTestId("rematch-cancel"));
    await tick(0);
    expect(posts()).toEqual([{ action: "request" }, { action: "cancel", requestId: REQUEST_ID }]);
    expect(screen.getByTestId("rematch")).toHaveAttribute("data-status", "cancelled");
    expect(screen.getByTestId("rematch-request")).toBeEnabled();
    expect(screen.queryByTestId("rematch-message")).toBeNull();
  });

  it("other player: sees the request through polling and can DECLINE; the requester then sees “Rematch declined”", async () => {
    const declined = rematchState({ requestId: REQUEST_ID, status: "declined", requestedByViewer: false });
    const { current, posts } = server(rematchState(), () => {
      current.rematch = declined;
      return json({ rematch: declined });
    });
    render(<OnlineMatch initialMatch={completed(1, 2)} />);
    await tick(0);
    expect(screen.getByTestId("rematch-request")).toBeInTheDocument();

    current.rematch = pendingTheirs;
    await tick(2500);
    expect(screen.getByTestId("rematch-message")).toHaveTextContent("Opponent wants a rematch");
    expect(screen.getByTestId("rematch-accept")).toBeEnabled();
    fireEvent.click(screen.getByTestId("rematch-decline"));
    await tick(0);
    expect(posts()).toEqual([{ action: "decline", requestId: REQUEST_ID }]);
    // The decliner is back to REMATCH without a message.
    expect(screen.getByTestId("rematch-request")).toBeEnabled();
    expect(screen.queryByTestId("rematch-message")).toBeNull();
    cleanup();

    server({ ...declined, requestedByViewer: true });
    render(<OnlineMatch initialMatch={completed(1)} />);
    await tick(0);
    expect(screen.getByTestId("rematch-message")).toHaveTextContent("Rematch declined");
    expect(screen.getByTestId("rematch-request")).toBeEnabled();
  });

  it("ACCEPT shows “Starting rematch…” and opens the new match once, with a clean round 1", async () => {
    const accepted = rematchState({ requestId: REQUEST_ID, status: "accepted", requestedByViewer: false, newMatchId: NEW_MATCH_ID });
    const { current, fetchMock, posts } = server(pendingTheirs, () => {
      current.rematch = accepted;
      return json({ rematch: accepted });
    });
    const opened: MatchStateView[] = [];
    render(<OnlineMatch initialMatch={completed(1, 2)} onOpenMatch={(m) => opened.push(m)} />);
    await tick(0);

    fireEvent.click(screen.getByTestId("rematch-accept"));
    expect(screen.getByTestId("rematch-message")).toHaveTextContent("Starting rematch…");
    await tick(0);
    expect(posts()).toEqual([{ action: "accept", requestId: REQUEST_ID }]);
    expect(opened).toEqual([newMatch]);
    expect(fetchMock).toHaveBeenCalledWith(`/api/online/matches/${NEW_MATCH_ID}`, { cache: "no-store", headers: { "x-rps-client": "2" } });

    // Polling stops after opening; the new match is opened only once.
    const calls = fetchMock.mock.calls.length;
    await tick(10_000);
    expect(fetchMock.mock.calls.length).toBe(calls);
    expect(opened).toHaveLength(1);
  });

  it("requester: an acceptance seen through polling opens the same new match in the room", async () => {
    const { current } = server(pendingMine);
    render(<RoomViewWithMatch />);
    await tick(0);
    expect(screen.getByTestId("rematch-message")).toHaveTextContent("Waiting for opponent…");

    current.rematch = { ...pendingMine, status: "accepted", newMatchId: NEW_MATCH_ID };
    await tick(2500);
    // The room now shows the new match from round 1: move choice, no result, no rematch panel.
    expect(screen.getByTestId("online-match")).toHaveAttribute("data-phase", "choose");
    expect(screen.queryByTestId("match-result")).toBeNull();
    expect(screen.queryByTestId("rematch")).toBeNull();
  });

  it("a stale action shows a stable message and refreshes to the current state", async () => {
    const { current } = server(pendingTheirs, () => {
      current.rematch = rematchState({ requestId: REQUEST_ID, status: "cancelled", requestedByViewer: false });
      return json({ error: { code: "REMATCH_CANCELLED" } }, 409);
    });
    render(<OnlineMatch initialMatch={completed(1, 2)} />);
    await tick(0);
    fireEvent.click(screen.getByTestId("rematch-accept"));
    await tick(0);
    expect(screen.getByTestId("rematch-error")).toHaveTextContent(/cancel/i);
    expect(screen.getByTestId("rematch-error")).not.toHaveTextContent(/REMATCH_|rps_|sql/i);
    expect(screen.getByTestId("rematch")).toHaveAttribute("data-status", "cancelled");
    expect(screen.getByTestId("rematch-request")).toBeEnabled();
  });

  it("refresh restores each state from the server without sending anything", async () => {
    for (const [initial, status, message] of [
      [rematchState(), "none", null],
      [pendingMine, "pending", "Waiting for opponent…"],
      [pendingTheirs, "pending", "Opponent wants a rematch"],
      [rematchState({ requestId: REQUEST_ID, status: "cancelled", requestedByViewer: true }), "cancelled", null],
    ] as const) {
      const { posts } = server(initial);
      render(<OnlineMatch initialMatch={completed(1)} />);
      await tick(5000);
      expect(screen.getByTestId("rematch")).toHaveAttribute("data-status", status);
      if (message) expect(screen.getByTestId("rematch-message")).toHaveTextContent(message);
      else expect(screen.queryByTestId("rematch-message")).toBeNull();
      expect(posts()).toEqual([]);
      cleanup();
    }
  });

  it("stops polling when access to the match is lost", async () => {
    const fetchMock = vi.fn(async () => json({ error: { code: "MATCH_NOT_FOUND" } }, 404));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={completed(1)} />);
    await tick(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

function RoomViewWithMatch() {
  return (
    <RoomView
      initialRoom={{
        roomId: ROOM_ID,
        joinCode: "ABCD2345",
        status: "full",
        stateVersion: 2,
        createdAt: "2026-12-10T00:00:00Z",
        updatedAt: "2026-12-10T00:00:00Z",
        viewerSeat: 1,
        members: [
          { seat: 1, isViewer: true, joinedAt: "2026-12-10T00:00:00Z" },
          { seat: 2, isViewer: false, joinedAt: "2026-12-10T00:00:00Z" },
        ],
      }}
      initialMatch={completed(1)}
    />
  );
}

describe("WS-06 Room lifecycle and player departure", () => {
  const leaveUrl = `/api/online/rooms/${ROOM_ID}/leave`;
  const forfeit = (forfeitedSeat: 1 | 2, viewerSeat: 1 | 2, overrides: Partial<MatchStateView> = {}) =>
    state({
      status: "completed",
      stateVersion: 4,
      viewerSeat,
      viewerMoveSubmitted: viewerSeat === 1,
      viewerMove: viewerSeat === 1 ? "rock" : null,
      opponentMoveSubmitted: viewerSeat === 2,
      moves: null,
      winnerSeat: forfeitedSeat === 1 ? 2 : 1,
      endReason: "forfeit",
      forfeitedSeat,
      completedAt: "2026-12-10T00:01:00Z",
      ...overrides,
    });
  const roomState = (overrides: Partial<RoomStateView> = {}): RoomStateView => ({
    roomId: ROOM_ID,
    joinCode: "ABCD2345",
    status: "full",
    stateVersion: 2,
    createdAt: "2026-12-10T00:00:00Z",
    updatedAt: "2026-12-10T00:00:00Z",
    viewerSeat: 1,
    members: [
      { seat: 1, isViewer: true, joinedAt: "2026-12-10T00:00:00Z" },
      { seat: 2, isViewer: false, joinedAt: "2026-12-10T00:00:00Z" },
    ],
    ...overrides,
  });
  const closedRoom = (closedBySeat: 1 | 2, overrides: Partial<RoomStateView> = {}) =>
    roomState({ status: "closed", stateVersion: 3, closedAt: "2026-12-10T00:02:00Z", closedBySeat, ...overrides });
  const leaveCalls = (fetchMock: { mock: { calls: unknown[][] } }) =>
    fetchMock.mock.calls.filter((call) => call[0] === leaveUrl);

  it("active match: Leave room asks for confirmation; Stay keeps playing and sends nothing", async () => {
    const fetchMock = vi.fn(async () => json({ match: state() }));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={state()} />);

    // Back to Lobby (resumable) stays next to the explicit Leave room.
    expect(screen.getByTestId("match-back-to-lobby")).toHaveAttribute("href", "/online");
    fireEvent.click(screen.getByTestId("leave-room"));
    expect(screen.getByTestId("leave-room-confirm")).toHaveTextContent("The match ends now and you lose by forfeit.");
    // Two choices only: leave or stay.
    expect(screen.queryByTestId("match-back-to-lobby")).toBeNull();
    fireEvent.click(screen.getByTestId("leave-room-stay"));
    expect(screen.queryByTestId("leave-room-confirm")).toBeNull();
    expect(screen.getByTestId("match-back-to-lobby")).toBeInTheDocument();
    expect(screen.getByTestId("leave-room")).toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Choose your move" })).toBeInTheDocument();
    await tick(0);
    expect(leaveCalls(fetchMock)).toHaveLength(0);
  });

  it.each([1, 2] as const)("seat %i (Host or Guest alike) leaves: sent once, then straight to the Lobby; the forfeit result is kept for coming back", async (seat) => {
    const result = forfeit(seat, seat);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
      url === leaveUrl && init?.method === "POST"
        ? json({ room: closedRoom(seat, { viewerSeat: seat }), match: result })
        : json({ match: state({ viewerSeat: seat }) }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <OnlineMatch initialMatch={state({ viewerSeat: seat })} />
      </Activity>
    );
    const view = render(page("visible"));

    fireEvent.click(screen.getByTestId("leave-room"));
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    await tick(0);
    expect(nav.push).toHaveBeenCalledExactlyOnceWith("/online");
    expect(screen.queryByTestId("match-result")).toBeNull();
    expect(screen.getByTestId("leave-room-confirm-button")).toBeDisabled();

    // Next.js hides this route when the Lobby is shown; Back shows it again.
    view.rerender(page("hidden"));
    await tick(0);
    view.rerender(page("visible"));
    await tick(0);
    expect(nav.push).toHaveBeenCalledTimes(1);

    expect(leaveCalls(fetchMock)).toEqual([[leaveUrl, expect.objectContaining({ method: "POST", body: JSON.stringify({ expectedMatchId: MATCH_ID }) })]]);
    expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", "lose");
    expect(screen.getByTestId("match-result")).toHaveAttribute("data-end-reason", "forfeit");
    expect(screen.getByTestId("match-forfeit")).toHaveTextContent("You left the room. You lose by forfeit.");
    expect(screen.getByTestId("match-you-status")).toHaveTextContent("Left the room");
    expect(screen.getByTestId("match-opponent-status")).toHaveTextContent("Wins by forfeit");
    expect(screen.getByTestId("match-player-opponent")).toHaveClass("is-winner");
    // No rematch after a forfeit (the room is closed); only the way back to the lobby.
    expect(screen.queryByTestId("rematch")).toBeNull();
    expect(screen.queryByTestId("leave-room")).toBeNull();
    expect(screen.getByTestId("match-back-to-lobby")).toHaveClass("online-action--nav");
  });

  it.each([
    [1, 2, "Host (P1) left the room. You win by forfeit!"],
    [2, 1, "Guest (P2) left the room. You win by forfeit!"],
  ] as const)("remaining player: seat %i left, seat %i sees “%s” through polling", async (leaver, viewer, text) => {
    const fetchMock = vi.fn(async () => json({ match: forfeit(leaver, viewer) }));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={state({ viewerSeat: viewer, stateVersion: 2, opponentMoveSubmitted: true })} />);
    await tick(2500);

    expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", "win");
    expect(screen.getByTestId("match-result")).toHaveTextContent("YOU WIN!");
    expect(screen.getByTestId("match-forfeit")).toHaveTextContent(text);
    expect(screen.getByTestId("match-forfeit")).toHaveAttribute("data-leaver-seat", String(leaver));
    expect(screen.getByTestId("match-player-you")).toHaveClass("is-winner");
    // The unresolved round's moves stay hidden: no hand artwork at all.
    expect(handSources("match-player-you")).toEqual([]);
    expect(handSources("match-player-opponent")).toEqual([]);
    expect(screen.queryByTestId("rematch")).toBeNull();

    const calls = fetchMock.mock.calls.length;
    await tick(10_000);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it("forfeit during Tie-break keeps the score and resolved rounds; no “Decided in Tie-break” badge", () => {
    vi.stubGlobal("fetch", vi.fn());
    const r = (n: number, type: "main" | "tiebreak", typeRound: number, winnerSeat: 1 | 2 | null) => ({
      round: n,
      roundType: type,
      typeRound,
      winnerSeat,
      moves: [
        { seat: 1 as const, move: "rock" as const },
        { seat: 2 as const, move: winnerSeat === 1 ? ("scissors" as const) : winnerSeat === 2 ? ("paper" as const) : ("rock" as const) },
      ],
    });
    render(
      <OnlineMatch
        initialMatch={forfeit(2, 1, {
          matchFormat: "best_of_3",
          targetWins: 2,
          maxRounds: 3,
          currentRound: 5,
          phase: "tiebreak",
          tiebreakRound: 2,
          tiebreakDraws: 1,
          mainRoundsPlayed: 3,
          seat1Wins: 1,
          seat2Wins: 1,
          draws: 1,
          rounds: [r(1, "main", 1, 1), r(2, "main", 2, 2), r(3, "main", 3, null), r(4, "tiebreak", 1, null)],
        })}
      />,
    );
    expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", "win");
    expect(screen.getByTestId("match-forfeit")).toHaveTextContent("Guest (P2) left the room. You win by forfeit!");
    expect(screen.getByTestId("match-score")).toHaveAccessibleName("Score: you 1, opponent 1");
    expect(screen.queryByTestId("match-tiebreak")).toBeNull();
    expect(within(screen.getByTestId("match-history")).getAllByRole("listitem")).toHaveLength(4);
  });

  it("refresh after a forfeit restores the final result without any request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomView initialRoom={closedRoom(2)} initialMatch={forfeit(2, 1)} />);
    await tick(10_000);
    expect(screen.getByTestId("match-forfeit")).toHaveTextContent("Guest (P2) left the room. You win by forfeit!");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a failed leave request shows a message and can be retried safely", async () => {
    const responses = [json({ error: { code: "SERVER_ERROR" } }, 500), json({ room: closedRoom(1), match: forfeit(1, 1) })];
    const fetchMock = vi.fn(async (url: string) => (url === leaveUrl ? responses.shift()! : json({ match: state() })));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={state()} />);
    fireEvent.click(screen.getByTestId("leave-room"));
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    await tick(0);
    expect(screen.getByTestId("leave-room-error")).toHaveTextContent("Something went wrong");
    expect(screen.queryByTestId("match-forfeit")).toBeNull();
    expect(nav.push).not.toHaveBeenCalled();
    // Still in the match, and up to date again.
    const reads = fetchMock.mock.calls.length;
    await tick(2500);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(reads);
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    await tick(0);
    expect(nav.push).toHaveBeenCalledExactlyOnceWith("/online");
    expect(leaveCalls(fetchMock)).toHaveLength(2);
  });

  it("unexpected disconnection is not a departure: unload, offline and unmount never send leave", async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () => {
      throw new TypeError("offline");
    });
    vi.stubGlobal("fetch", fetchMock);
    const { unmount } = render(<OnlineMatch initialMatch={waiting} />);
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("beforeunload"));
    document.dispatchEvent(new Event("visibilitychange"));
    await tick(10_000);
    // Still the persisted, resumable match; nothing but match reads.
    expect(screen.getByTestId("match-waiting")).toBeInTheDocument();
    unmount();
    await tick(5000);
    expect(leaveCalls(fetchMock)).toHaveLength(0);
    expect(fetchMock.mock.calls.every(([url]) => url === `/api/online/matches/${MATCH_ID}`)).toBe(true);
  });

  it("result screen: when the opponent leaves after the result, the rematch panel says so and stops", async () => {
    const fetchMock = vi.fn(async () =>
      json({ rematch: { ...rematchState({ requestId: REQUEST_ID, status: "cancelled", requestedByViewer: true }), roomClosed: true, closedByViewer: false } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={completed(1)} />);
    await tick(0);
    expect(screen.getByTestId("rematch")).toHaveAttribute("data-status", "closed");
    expect(screen.getByTestId("rematch-message")).toHaveTextContent("Guest (P2) left the room. No rematch.");
    expect(screen.queryByTestId("rematch-request")).toBeNull();
    expect(screen.getByTestId("match-back-to-lobby")).toBeInTheDocument();
    await tick(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  describe("Close Room & Back to Lobby leaves the room after a normal result", () => {
    const renderResult = (viewerSeat: 1 | 2 = 1, onOpenMatch?: (match: MatchStateView) => void) =>
      render(<OnlineMatch initialMatch={completed(1, viewerSeat)} onOpenMatch={onOpenMatch} />);
    const toLobby = async () => {
      fireEvent.click(screen.getByTestId("match-back-to-lobby"));
      await tick(0);
    };
    const rematchUrl = `/api/online/matches/${MATCH_ID}/rematch`;
    /** GET rematch returns `current`; POST leave closes the room (the match result is returned unchanged). */
    function resultServer(initial: RematchStateView, viewerSeat: 1 | 2 = 1) {
      const current = { rematch: initial };
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === leaveUrl && init?.method === "POST") {
          current.rematch = {
            ...current.rematch,
            status: current.rematch.status === "pending" ? "cancelled" : current.rematch.status,
            roomClosed: true,
            closedByViewer: true,
          };
          return json({ room: closedRoom(viewerSeat, { viewerSeat }), match: completed(1, viewerSeat) });
        }
        if (url === rematchUrl) return json({ rematch: current.rematch });
        return json({ match: completed(1, viewerSeat) });
      });
      vi.stubGlobal("fetch", fetchMock);
      return { current, fetchMock };
    }
    const posts = (fetchMock: { mock: { calls: unknown[][] } }) =>
      fetchMock.mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === "POST").map((call) => call[0]);

    it("says that it closes the room, and only while it does", async () => {
      resultServer(rematchState());
      renderResult();
      await tick(0);
      const back = screen.getByTestId("match-back-to-lobby");
      expect(back).toHaveTextContent(/^Close Room & Back to Lobby$/);
      expect(back).toHaveClass("online-action--nav");
      cleanup();
      // The room is closed already: nothing is left to close.
      resultServer(rematchState({ roomClosed: true, closedByViewer: false }));
      renderResult();
      await tick(0);
      expect(screen.getByTestId("match-back-to-lobby")).toHaveTextContent(/^Back to Lobby$/);
    });

    it("REMATCH and Close Room & Back to Lobby are the only actions; the page footer is hidden", async () => {
      const { fetchMock } = resultServer(rematchState());
      renderResult();
      await tick(0);
      const actions = [...screen.getByTestId("online-match").querySelectorAll("a, button")].map((el) => el.getAttribute("data-testid"));
      expect(actions).toEqual(["rematch-request", "match-back-to-lobby"]);
      expect(hidesFooter()).toBe(true);
      await tick(5000);
      expect(posts(fetchMock)).toEqual([]);
      cleanup();
      render(<OnlineMatch initialMatch={state()} />);
      expect(hidesFooter()).toBe(true); // also while playing
    });

    it("closes the room once, then opens the Lobby; the completed result stays and polling stops", async () => {
      const { fetchMock } = resultServer(rematchState());
      renderResult();
      await tick(0);
      fireEvent.click(screen.getByTestId("match-back-to-lobby"));
      await toLobby();

      expect(posts(fetchMock)).toEqual([leaveUrl]);
      expect(nav.push.mock.calls).toEqual([["/online"]]);
      expect(screen.getByTestId("rematch")).toHaveAttribute("data-status", "closed");
      expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", "win");
      expect(screen.getByTestId("match-result")).toHaveAttribute("data-end-reason", "normal");
      const calls = fetchMock.mock.calls.length;
      await tick(10_000);
      expect(fetchMock.mock.calls.length).toBe(calls);
    });

    it("with the opponent's request pending, leaving closes the room and the request is cancelled", async () => {
      const { current, fetchMock } = resultServer(
        rematchState({ requestId: REQUEST_ID, status: "pending", requestedByViewer: false }),
      );
      renderResult();
      await tick(0);
      await toLobby();
      expect(posts(fetchMock)).toEqual([leaveUrl]);
      expect(current.rematch.status).toBe("cancelled");
      expect(screen.queryByTestId("rematch-accept")).toBeNull();
      expect(nav.push).toHaveBeenCalledWith("/online");
    });

    it("cancels the viewer's own request before leaving", async () => {
      const pending = rematchState({ requestId: REQUEST_ID, status: "pending", requestedByViewer: true });
      const { current, fetchMock } = resultServer(pending);
      const base = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (url, init) => {
        if (url === rematchUrl && init?.method === "POST") current.rematch = { ...pending, status: "cancelled" };
        return base(url, init);
      });
      renderResult();
      await tick(0);
      await toLobby();
      expect(posts(fetchMock)).toEqual([rematchUrl, leaveUrl]);
      expect(nav.push).toHaveBeenCalledWith("/online");
    });

    it("a rematch accepted at the same moment is opened, never forfeited by leaving", async () => {
      const pending = rematchState({ requestId: REQUEST_ID, status: "pending", requestedByViewer: true });
      const { current, fetchMock } = resultServer(pending);
      const base = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (url, init) => {
        if (url === rematchUrl && init?.method === "POST") {
          current.rematch = { ...pending, status: "accepted", newMatchId: NEW_MATCH_ID };
          return json({ error: { code: "REMATCH_ALREADY_CREATED" } }, 409);
        }
        if (url.endsWith(NEW_MATCH_ID)) return json({ match: state({ matchId: NEW_MATCH_ID }) });
        return base(url, init);
      });
      const onOpenMatch = vi.fn();
      renderResult(1, onOpenMatch);
      await tick(0);
      await toLobby();
      expect(posts(fetchMock)).toEqual([rematchUrl]);
      expect(onOpenMatch).toHaveBeenCalledWith(expect.objectContaining({ matchId: NEW_MATCH_ID }));
      expect(nav.push).not.toHaveBeenCalled();
    });

    it("a failed departure is reported once; a second attempt no longer keeps the player on the result", async () => {
      const { fetchMock } = resultServer(rematchState());
      const base = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (url, init) => (url === leaveUrl ? json({}, 500) : base(url, init)));
      renderResult();
      await tick(0);
      await toLobby();
      expect(screen.getByTestId("rematch-error")).toHaveTextContent("Connection problem.");
      expect(nav.push).not.toHaveBeenCalled();
      await toLobby();
      expect(nav.push).toHaveBeenCalledWith("/online");
    });

    it("the opponent sees the closed room through polling and can no longer request or accept a rematch", async () => {
      const pendingMine = rematchState({ requestId: REQUEST_ID, status: "pending", requestedByViewer: true });
      const { current, fetchMock } = resultServer(pendingMine, 2);
      render(<OnlineMatch initialMatch={completed(1, 2)} />);
      await tick(0);
      expect(screen.getByTestId("rematch-cancel")).toBeEnabled();

      // Seat 1 (Host) leaves elsewhere: the server cancelled the request and closed the room.
      current.rematch = { ...pendingMine, status: "cancelled", roomClosed: true, closedByViewer: false };
      await tick(2500);
      expect(screen.getByTestId("rematch")).toHaveAttribute("data-status", "closed");
      expect(screen.getByTestId("rematch-message")).toHaveTextContent("Host (P1) left the room. No rematch.");
      for (const id of ["rematch-request", "rematch-accept", "rematch-decline", "rematch-cancel", "leave-room"]) {
        expect(screen.queryByTestId(id)).toBeNull();
      }
      expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", "lose");
      // Already closed: Back to Lobby only navigates.
      await toLobby();
      expect(nav.push).toHaveBeenCalledWith("/online", "link");
      expect(posts(fetchMock)).toEqual([]);
    });

    it("refresh / re-entry of the closed room keeps the completed result and the closed state; nothing is sent", async () => {
      const { fetchMock } = resultServer(
        rematchState({ requestId: REQUEST_ID, status: "cancelled", requestedByViewer: false, roomClosed: true, closedByViewer: true }),
      );
      render(<RoomView initialRoom={closedRoom(1)} initialMatch={completed(1)} />);
      await tick(10_000);
      expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", "win");
      expect(screen.getByTestId("match-result")).toHaveAttribute("data-end-reason", "normal");
      expect(screen.getByTestId("rematch-message")).toHaveTextContent("You left the room.");
      expect(screen.queryByTestId("rematch-request")).toBeNull();
      expect(screen.queryByTestId("leave-room")).toBeNull();
      expect(posts(fetchMock)).toEqual([]);
    });

    it("forfeit results are unchanged: no Leave room and no rematch panel", () => {
      vi.stubGlobal("fetch", vi.fn());
      render(<OnlineMatch initialMatch={forfeit(2, 1)} />);
      expect(screen.getByTestId("match-forfeit")).toHaveTextContent("Guest (P2) left the room. You win by forfeit!");
      expect(screen.queryByTestId("leave-room")).toBeNull();
      expect(screen.queryByTestId("rematch")).toBeNull();
    });
  });

  it("the opponent left a moment earlier: the winner stays and sees the result instead of going to the Lobby", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url === leaveUrl ? json({ accepted: true, room: closedRoom(2), match: forfeit(2, 1) }) : json({ match: state() }),
    ));
    render(<OnlineMatch initialMatch={state()} />);
    fireEvent.click(screen.getByTestId("leave-room"));
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    await tick(0);
    expect(screen.getByTestId("match-forfeit")).toHaveTextContent("You win by forfeit!");
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("the room expired a moment earlier: the notice is shown as for everybody else", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url === leaveUrl
        ? json({ accepted: true, room: roomState({ status: "closed", stateVersion: 3, closedBySeat: null, closeReason: "waiting_expired" }), match: null })
        : json({ match: null }),
    ));
    render(<RoomView initialRoom={roomState({ status: "waiting", stateVersion: 1 })} />);
    fireEvent.click(screen.getByTestId("leave-room"));
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    await tick(0);
    expect(screen.getByTestId("room-closed-reason")).toHaveTextContent("The room's 3 minutes are over.");
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("a poll that learns of the closed room before the leave response never shows it to the player who leaves", async () => {
    let answerPoll: (response: Response) => void = () => {};
    let answerLeave: (response: Response) => void = () => {};
    const fetchMock = vi.fn((url: string) =>
      new Promise<Response>((resolve) => {
        if (url === leaveUrl) answerLeave = resolve;
        else answerPoll = resolve;
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomView initialRoom={roomState({ status: "waiting", stateVersion: 1 })} />);
    await tick(1000); // a poll is on its way
    fireEvent.click(screen.getByTestId("leave-room"));
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    answerPoll(json({ room: closedRoom(1) }));
    await tick(5000);
    expect(screen.queryByTestId("room-closed")).toBeNull();
    expect(nav.push).not.toHaveBeenCalled(); // not before the server has confirmed
    expect(fetchMock).toHaveBeenCalledTimes(2); // and no further polls
    answerLeave(json({ accepted: true, room: closedRoom(1), match: null }));
    await tick(5000);
    expect(screen.queryByTestId("room-closed")).toBeNull();
    expect(nav.push).toHaveBeenCalledExactlyOnceWith("/online");
  });

  it("a player who opened another page before the leave response is not taken to the Lobby", async () => {
    let answerLeave: (response: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn((url: string) =>
      url === leaveUrl ? new Promise<Response>((resolve) => (answerLeave = resolve)) : Promise.resolve(json({ match: null })),
    ));
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <RoomView initialRoom={roomState({ status: "waiting", stateVersion: 1 })} />
      </Activity>
    );
    const view = render(page("visible"));
    fireEvent.click(screen.getByTestId("leave-room"));
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    view.rerender(page("hidden"));
    answerLeave(json({ accepted: true, room: closedRoom(1), match: null }));
    await tick(0);
    expect(nav.push).not.toHaveBeenCalled();
    view.rerender(page("visible"));
    await tick(0);
    expect(screen.getByTestId("room-closed-reason")).toHaveTextContent("You left this room.");
  });

  it("waiting room: Stay keeps the room; a failed leave stays and can be retried; leaving opens the Lobby", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
      url === leaveUrl && init?.method === "POST"
        ? leaveCalls(fetchMock).length === 1
          ? json({ error: { code: "SERVER_ERROR" } }, 500)
          : json({ room: closedRoom(1, { status: "closed", members: [roomState().members[0]] }), match: null })
        : json({ room: roomState({ status: "waiting", stateVersion: 1 }) }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomView initialRoom={roomState({ status: "waiting", stateVersion: 1, members: [roomState().members[0]] })} />);
    fireEvent.click(screen.getByTestId("leave-room"));
    expect(screen.getByTestId("leave-room-confirm")).toHaveTextContent("Leave the room? The room will be closed.");
    expect(screen.queryByTestId("room-back-to-lobby")).toBeNull();
    expect(within(screen.getByTestId("room-state")).getAllByRole("button").map((button) => button.textContent)).toEqual(["Leave room", "Stay"]);
    fireEvent.click(screen.getByTestId("leave-room-stay"));
    expect(screen.getByTestId("room-back-to-lobby")).toHaveAttribute("href", "/online");
    expect(leaveCalls(fetchMock)).toHaveLength(0);

    fireEvent.click(screen.getByTestId("leave-room"));
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    await tick(0);
    expect(screen.getByTestId("leave-room-error")).toHaveTextContent("Something went wrong");
    expect(screen.getByTestId("room-state")).toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    await tick(0);
    expect(leaveCalls(fetchMock)).toHaveLength(2);
    expect(nav.push).toHaveBeenCalledExactlyOnceWith("/online");
    expect(screen.queryByTestId("room-closed")).toBeNull();
    const calls = fetchMock.mock.calls.length;
    await tick(10_000);
    // Closed is final: no more room polling, and never a match start.
    expect(fetchMock.mock.calls.length).toBe(calls);
    expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith("/match") && init?.method === "POST")).toBe(false);
  });

  it("re-entering a closed room without a match shows who left and never starts a match", async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => json({ match: null }));
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomView initialRoom={closedRoom(2)} />);
    await tick(10_000);
    expect(screen.getByTestId("room-closed-reason")).toHaveTextContent("Guest (P2) left this room.");
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
      [`/api/online/rooms/${ROOM_ID}/match`, "GET"],
    ]);
  });

  it("re-entering a closed room recovers its forfeit match when the server render had none", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ match: forfeit(1, 2) })));
    render(<RoomView initialRoom={closedRoom(1, { viewerSeat: 2 })} />);
    await tick(0);
    expect(screen.getByTestId("match-forfeit")).toHaveTextContent("Host (P1) left the room. You win by forfeit!");
  });

  it("full room: the opponent leaves before the match starts → the start answers ROOM_CLOSED and the room shows closed", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === `/api/online/rooms/${ROOM_ID}/match`) {
        return init?.method === "POST" ? json({ error: { code: "ROOM_CLOSED" } }, 409) : json({ match: null });
      }
      return json({ room: closedRoom(2) });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomView initialRoom={roomState()} />);
    await tick(0);
    expect(screen.getByTestId("room-closed-reason")).toHaveTextContent("Guest (P2) left this room.");
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST").length;
    await tick(10_000);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST").length).toBe(posts);
  });
});
