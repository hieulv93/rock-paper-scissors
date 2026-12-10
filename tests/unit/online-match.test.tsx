import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { OnlineMatch } from "@/features/online/components/online-match";
import { RoomView } from "@/features/online/components/room-view";
import type { MatchStateView, RoomStateView } from "@/features/online/server-api";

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

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

// The hands are Computer Mode's BattleHand: all three gestures are mounted, only the shown one is not `hidden`, and the
// pose is "fist" until a move is known to this viewer.
const handPose = (testId: string) => screen.getByTestId(testId).querySelector(".battle-hand")?.getAttribute("data-pose");
const shownHand = (testId: string) =>
  Array.from(screen.getByTestId(testId).querySelectorAll<HTMLImageElement>(".battle-hand img"))
    .filter((img) => !img.hidden)
    .map((img) => img.getAttribute("src"));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
});

afterEach(() => {
  cleanup();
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
    expect(handPose("match-player-you")).toBe("rock");
    expect(shownHand("match-player-you")).toEqual(["/images/quick-play/hands/player-rock.svg"]);
    // Opponent: a neutral "?" only, no hand pose (no move is known to the client).
    expect(screen.getByTestId("match-opponent-hidden")).toHaveTextContent("?");
    expect(handPose("match-player-opponent")).toBeUndefined();
  });

  it("shows the opponent as locked in without any move value", () => {
    vi.stubGlobal("fetch", vi.fn());
    render(<OnlineMatch initialMatch={state({ stateVersion: 2, opponentMoveSubmitted: true })} />);
    expect(screen.getByTestId("match-opponent-status")).toHaveTextContent("Locked in");
    expect(screen.getByTestId("match-player-opponent")).not.toHaveTextContent(/rock|paper|scissors/i);
    expect(screen.getByTestId("match-opponent-hidden")).toHaveTextContent("?");
    expect(handPose("match-player-opponent")).toBeUndefined();
  });

  it("polls, ignores stale responses, reveals the server result once completed and then stops polling", async () => {
    const responses = [json({ match: state({ stateVersion: 1 }) }), json({ match: completed(2) })];
    const fetchMock = vi.fn(async () => responses.shift() ?? json({ match: completed(2) }));
    vi.stubGlobal("fetch", fetchMock);
    render(<OnlineMatch initialMatch={waiting} />);

    await tick(2500);
    expect(fetchMock).toHaveBeenCalledWith(`/api/online/matches/${MATCH_ID}`, { cache: "no-store" });
    expect(screen.getByTestId("online-match")).toHaveAttribute("data-phase", "waiting");

    await tick(2500);
    const result = screen.getByTestId("match-result");
    expect(result).toHaveAttribute("data-outcome", "lose");
    expect(result).toHaveTextContent("YOU LOSE");
    expect(shownHand("match-player-you")).toEqual(["/images/quick-play/hands/player-rock.svg"]);
    expect(shownHand("match-player-opponent")).toEqual(["/images/quick-play/hands/computer-paper.svg"]);
    expect(screen.getByTestId("match-player-opponent")).toHaveClass("is-winner");
    expect(screen.getByTestId("match-back-to-lobby")).toHaveAttribute("href", "/online");

    const calls = fetchMock.mock.calls.length;
    await tick(10_000);
    expect(fetchMock.mock.calls.length).toBe(calls);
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
    expect(screen.getByTestId("match-back-to-lobby")).toHaveClass("primary-button");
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
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomView initialRoom={room("full")} initialMatch={completed(1)} />);
    await tick(10_000);
    expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", "win");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("waiting room: no match request until the opponent joins", async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () => json({ room: room("waiting") }));
    vi.stubGlobal("fetch", fetchMock);
    render(<RoomView initialRoom={room("waiting")} />);
    await tick(3000);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([`/api/online/rooms/${ROOM_ID}`]);
    expect(screen.getByTestId("room-match-status")).toHaveTextContent("Share the room code");
  });
});
