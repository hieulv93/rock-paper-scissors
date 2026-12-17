import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OnlineMatch } from "@/features/online/components/online-match";
import { RematchPanel } from "@/features/online/components/rematch-panel";
import { RoomView } from "@/features/online/components/room-view";
import { matchPollMs, nextClockOffset, toMatchClock } from "@/features/online/match-clock";
import type { MatchStateView, RoomStateView } from "@/features/online/server-api";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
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
        onNavigate?.({ preventDefault: () => undefined });
      }}
    />
  ),
}));

const MATCH_ID = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const NEW_MATCH_ID = "99999999-8888-4777-8666-555555555555";
const ROOM_ID = "11111111-2222-4333-8444-555555555555";

// The server clock is 90 seconds ahead of the device: every displayed time must come from the server.
const SKEW_MS = 90_000;
const serverTime = () => Date.now() + SKEW_MS;
const iso = (ms: number) => new Date(ms).toISOString();

const round1 = {
  round: 1,
  winnerSeat: 1 as const,
  moves: [
    { seat: 1 as const, move: "rock" as const },
    { seat: 2 as const, move: "scissors" as const },
  ],
};

/** A timed Best of 3 match whose current round opens `opensIn` ms from now. */
function timed(opensIn: number, overrides: Partial<MatchStateView> = {}): MatchStateView {
  const opensAt = serverTime() + opensIn;
  return {
    matchId: MATCH_ID,
    sourceType: "private_room",
    roomId: ROOM_ID,
    status: "in_progress",
    stateVersion: 1,
    matchFormat: "best_of_3",
    targetWins: 2,
    maxRounds: 3,
    currentRound: 1,
    seat1Wins: 0,
    seat2Wins: 0,
    draws: 0,
    rounds: [],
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
    createdAt: "2026-12-16T00:00:00Z",
    startedAt: "2026-12-16T00:00:00Z",
    completedAt: null,
    roundAttempt: 1,
    serverNow: iso(serverTime()),
    syncRequired: true,
    roundOpensAt: iso(opensAt),
    roundDeadlineAt: iso(opensAt + 10_000),
    viewerReady: false,
    opponentReady: false,
    ...overrides,
  };
}

const afterRound1 = (opensIn: number, overrides: Partial<MatchStateView> = {}) =>
  timed(opensIn, { currentRound: 2, seat1Wins: 1, rounds: [round1], stateVersion: 3, ...overrides });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

type Call = { url: string; method: string; body: unknown; headers: Record<string, string> };

/** A server whose match state the test replaces; `on` overrides one route. */
function server(initial: MatchStateView) {
  const world = {
    match: initial,
    calls: [] as Call[],
    on: {} as Record<string, (call: Call) => Response | Promise<Response>>,
    count: (suffix: string) => world.calls.filter((call) => call.url.endsWith(suffix)).length,
    last: (suffix: string) => world.calls.filter((call) => call.url.endsWith(suffix)).at(-1),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const call: Call = {
        url,
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
        headers: (init?.headers ?? {}) as Record<string, string>,
      };
      world.calls.push(call);
      const key = Object.keys(world.on).find((suffix) => url.endsWith(suffix));
      if (key) return world.on[key](call);
      return json({ match: { ...world.match, serverNow: iso(serverTime()) } });
    }),
  );
  return world;
}

async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const phase = () => screen.getByTestId("online-match").getAttribute("data-phase");
const seconds = () => Number(screen.getByTestId("match-clock-seconds").textContent);
const moves = () => screen.queryByRole("group", { name: "Choose your move" });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("match clock model", () => {
  it("derives the phase and the seconds from the server's times only", () => {
    const match = timed(3000);
    const opens = Date.parse(match.roundOpensAt!);
    expect(toMatchClock(match, opens - 3000)).toMatchObject({ phase: "get-ready", secondsLeft: 3 });
    expect(toMatchClock(match, opens - 1)).toMatchObject({ phase: "get-ready", secondsLeft: 1 });
    expect(toMatchClock(match, opens)).toMatchObject({ phase: "open", secondsLeft: 10 });
    expect(toMatchClock(match, opens + 9_699)).toMatchObject({ phase: "open", secondsLeft: 1 });
    expect(toMatchClock(match, opens + 9_700)).toMatchObject({ phase: "checking", secondsLeft: 0 });
    expect(toMatchClock({ ...match, currentRound: 2 }, opens - 1)).toMatchObject({ phase: "break", replay: false });
    expect(toMatchClock({ ...match, roundAttempt: 2 }, opens - 1)).toMatchObject({ phase: "break", replay: true });
  });

  it("is off without the server's times and for a match that is over", () => {
    const match = timed(3000);
    expect(toMatchClock({ ...match, roundOpensAt: undefined }, 0)).toBeNull();
    expect(toMatchClock({ ...match, status: "cancelled" }, 0)).toBeNull();
    expect(toMatchClock({ ...match, status: "completed" }, 0)).toBeNull();
    expect(matchPollMs(null, false)).toBe(2500);
  });

  it("estimates the server clock from the request time, without jitter, and corrects a wrong first guess", () => {
    const at = (ms: number) => iso(ms);
    const guess = nextClockOffset(null, at(1_000_000), null, 500_000);
    expect(guess).toEqual({ ms: 500_000, measured: false });
    const first = nextClockOffset(guess, at(1_000_000), 499_000, 499_400); // between 500600 and 501000
    expect(first).toEqual({ ms: 500_800, measured: true });
    expect(nextClockOffset(first, at(1_002_000), 1_200_900 - 700_000, 1_201_500 - 700_000)).toBe(first);
    // The device clock was changed: the old estimate is outside the new bounds.
    expect(nextClockOffset(first, at(1_000_000), 100_000, 100_200)).toEqual({ ms: 899_900, measured: true });
    expect(nextClockOffset(first, "not a date", 0, 0)).toBe(first);
  });
});

describe("lost connection", () => {
  it("says so during a running match, keeps the state on screen, and stops when the server answers again", async () => {
    const world = server(timed(3000));
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    expect(screen.queryByTestId("connection-lost")).toBeNull();
    world.on["/sync"] = () => Promise.reject(new TypeError("Failed to fetch"));
    await tick(5000);
    expect(screen.getByTestId("connection-lost")).toHaveTextContent("Connection problem. Trying again");
    expect(screen.getByTestId("online-match")).toBeVisible();
    delete world.on["/sync"];
    await tick(5000);
    expect(screen.queryByTestId("connection-lost")).toBeNull();
  });
});

describe("Get Ready", () => {
  it("counts down 3 seconds with no moves, then opens the moves by itself with a 10-second countdown", async () => {
    const world = server(timed(3000));
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    expect(phase()).toBe("get-ready");
    expect(screen.getByTestId("match-get-ready")).toHaveTextContent(/Get Ready.*Round 1 starts in 3/);
    expect(moves()).toBeNull();
    expect(screen.queryByTestId("match-next-round")).toBeNull();
    // It asks at once through the sync route, never through GET.
    expect(world.calls[0]).toMatchObject({ url: `/api/online/matches/${MATCH_ID}/sync`, method: "POST" });

    await tick(1200);
    expect(seconds()).toBe(2);
    await tick(2000);
    expect(phase()).toBe("choose");
    expect(moves()).toBeInTheDocument();
    expect(screen.getByTestId("match-clock")).toHaveTextContent("Time left 10");
    expect(world.calls.every((call) => call.url.endsWith("/sync"))).toBe(true);
  });

  it("a player who opens the match late sees the same opening time, not a new 3 seconds", async () => {
    const world = server(timed(900));
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    expect(seconds()).toBe(1);
    await tick(1200);
    expect(phase()).toBe("choose");
  });

  it("a rematch opens with its own countdown", async () => {
    const world = server(timed(3000, { matchId: NEW_MATCH_ID }));
    world.on["/rematch"] = () =>
      json({ rematch: { sourceMatchId: MATCH_ID, requestId: "r", status: "accepted", requestedByViewer: true, newMatchId: NEW_MATCH_ID, createdAt: null, updatedAt: null } });
    const onOpenMatch = vi.fn();
    render(<RematchPanel matchId={MATCH_ID} roomId={ROOM_ID} onOpenMatch={onOpenMatch} />);
    await tick(0);
    // The page says that it understands a timed match.
    expect(world.last(NEW_MATCH_ID)?.headers).toEqual({ "x-rps-client": "2" });
    cleanup();
    render(<OnlineMatch initialMatch={onOpenMatch.mock.calls[0][0]} />);
    expect(phase()).toBe("get-ready");
  });

  it("the waiting room notices the opponent within a second, and asks less often after 3 minutes", async () => {
    const room: RoomStateView = {
      roomId: ROOM_ID, joinCode: "ABCD2345", status: "waiting", stateVersion: 1, createdAt: "", updatedAt: "", viewerSeat: 1,
      members: [{ seat: 1, isViewer: true, joinedAt: "" }],
    };
    const world = server(timed(3000));
    world.on[ROOM_ID] = () => json({ room });
    render(<RoomView initialRoom={room} />);
    await tick(180_000);
    expect(world.calls).toHaveLength(180);
    await tick(30_000);
    expect(world.calls).toHaveLength(190);
  });
});

describe("Next Round", () => {
  it("shows the result with the button and the countdown, and opens by itself when nobody presses", async () => {
    const world = server(afterRound1(8000));
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    expect(phase()).toBe("round-result");
    expect(screen.getByTestId("round-result")).toHaveTextContent("Round 1 · YOU WIN!");
    expect(screen.getByTestId("match-next-round")).toHaveTextContent("Next round");
    expect(screen.getByTestId("match-clock")).toHaveTextContent("Next round in 8");
    expect(moves()).toBeNull();

    await tick(8200);
    expect(phase()).toBe("choose");
    expect(screen.queryByTestId("round-result")).toBeNull();
    expect(screen.getByTestId("match-round")).toHaveTextContent("Round 2 of 3");
    expect(world.count("/ready")).toBe(0);
  });

  it("one press waits for the opponent; with both, the server's earlier opening is shown to both players", async () => {
    const world = server(afterRound1(8000));
    world.on["/ready"] = () => {
      world.match = { ...world.match, viewerReady: true, stateVersion: 4 };
      return json({ match: { ...world.match, serverNow: iso(serverTime()) } });
    };
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    fireEvent.click(screen.getByTestId("match-next-round"));
    fireEvent.click(screen.getByTestId("match-next-round"));
    await tick(0);
    // Exactly one request, naming the round and attempt that wait to open.
    expect(world.count("/ready")).toBe(1);
    expect(world.last("/ready")).toMatchObject({ method: "POST", body: { round: 2, attempt: 1 } });
    expect(screen.getByTestId("match-next-waiting")).toHaveTextContent("Waiting for opponent…");
    expect(screen.queryByTestId("match-next-round")).toBeNull();

    // The opponent presses; this player learns it from the next poll, at most a second later.
    world.match = afterRound1(2000, { viewerReady: true, opponentReady: true, stateVersion: 5 });
    await tick(1000);
    expect(screen.getByTestId("match-clock")).toHaveTextContent("Round 2 starts in 1");
    await tick(1200);
    expect(phase()).toBe("choose");
  });

  it("a failed press reports it and can be repeated; the round still opens by itself", async () => {
    const world = server(afterRound1(8000));
    world.on["/ready"] = () => Promise.reject(new TypeError("offline"));
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    fireEvent.click(screen.getByTestId("match-next-round"));
    await tick(0);
    expect(screen.getByRole("alert")).toHaveTextContent("The next round starts by itself.");
    expect(screen.getByTestId("match-next-round")).toBeEnabled();
    await tick(8200);
    expect(phase()).toBe("choose");
  });

  it("a refresh during the pause shows the result and the remaining countdown, and does not press", async () => {
    const world = server(afterRound1(4000));
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    expect(phase()).toBe("round-result");
    expect(seconds()).toBe(4);
    expect(world.count("/ready")).toBe(0);
  });

  it("a new Tie-break round is announced and counted down the same way", async () => {
    const world = server(
      afterRound1(2000, { currentRound: 4, phase: "tiebreak", tiebreakRound: 1, viewerReady: true, opponentReady: true }),
    );
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    expect(screen.getByTestId("tiebreak-notice")).toBeInTheDocument();
    expect(screen.getByTestId("match-clock")).toHaveTextContent("Tie-break 1 starts in 2");
  });
});

describe("Move Timeout", () => {
  it("sends the move with round and attempt, and keeps the countdown while waiting", async () => {
    const world = server(timed(-1000));
    world.on["/moves"] = () => {
      world.match = { ...world.match, viewerMoveSubmitted: true, viewerMove: "rock", stateVersion: 2 };
      return json({ match: { ...world.match, serverNow: iso(serverTime()) } });
    };
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    fireEvent.click(screen.getByRole("button", { name: "Play Rock" }));
    await tick(0);
    expect(world.last("/moves")?.body).toEqual({ move: "rock", round: 1, attempt: 1 });
    expect(phase()).toBe("waiting");
    expect(screen.getByTestId("match-clock")).toHaveTextContent("Time left 9");
  });

  it("at zero the moves disappear, the page asks the server, and only the server's result is shown", async () => {
    const world = server(timed(-9000));
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    expect(screen.getByTestId("match-clock")).toHaveAttribute("class", "online-match__clock"); // no warning style
    await tick(800);
    expect(phase()).toBe("checking");
    expect(moves()).toBeNull();
    expect(screen.queryByTestId("round-result")).toBeNull();

    const before = world.count("/sync");
    world.match = afterRound1(8000, {
      seat1Wins: 0,
      seat2Wins: 1,
      rounds: [{ round: 1, winnerSeat: 2, timedOutSeat: 1, moves: [{ seat: 2, move: "paper" }] }],
    });
    await tick(400); // just after the deadline, without waiting for the next poll
    expect(world.count("/sync")).toBe(before + 1);
    expect(phase()).toBe("round-result");
    expect(screen.getByTestId("round-timeout")).toHaveTextContent("You did not play in time.");
    expect(screen.getByTestId("match-you-status")).toHaveTextContent("Did not play");
    expect(screen.getByTestId("match-opponent-status")).toHaveTextContent("Paper");
  });

  it("a move that arrives too late is not shown as played; the returned state replaces the round", async () => {
    const world = server(timed(-9500));
    world.on["/moves"] = () => json({ match: { ...timed(8000, { roundAttempt: 2, stateVersion: 2 }), accepted: false } });
    render(<OnlineMatch initialMatch={world.match} />);
    fireEvent.click(screen.getByRole("button", { name: "Play Paper" }));
    await tick(0);
    expect(phase()).toBe("replay");
    expect(screen.getByTestId("match-you-status")).toHaveTextContent("Did not play");
  });

  it("ROUND_NOT_OPEN: the same move is sent once more", async () => {
    const world = server(timed(-10));
    let refused = 0;
    world.on["/moves"] = () =>
      refused++ === 0
        ? json({ error: { code: "ROUND_NOT_OPEN" } }, 409)
        : json({ match: { ...world.match, viewerMoveSubmitted: true, viewerMove: "rock", stateVersion: 2 } });
    render(<OnlineMatch initialMatch={world.match} />);
    fireEvent.click(screen.getByRole("button", { name: "Play Rock" }));
    await tick(600);
    expect(world.count("/moves")).toBe(2);
    expect(phase()).toBe("waiting");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    [2, "win", "Your opponent missed two rounds in a row. You win the match!"],
    [1, "lose", "You missed two rounds in a row and lose the match."],
  ] as const)("two timeouts in a row by seat %i end the match: %s", async (seat, outcome, text) => {
    const winner = seat === 1 ? 2 : 1;
    const world = server(timed(0));
    render(
      <OnlineMatch
        initialMatch={{
          ...world.match,
          status: "completed",
          endReason: "timeout",
          winnerSeat: winner,
          completedAt: "2026-12-16T00:01:00Z",
          rounds: [{ round: 1, winnerSeat: winner, timedOutSeat: seat, moves: [{ seat: winner, move: "rock" }] }],
          moves: [{ seat: winner, move: "rock" }],
        }}
      />,
    );
    expect(screen.getByTestId("match-result")).toHaveAttribute("data-outcome", outcome);
    expect(screen.getByTestId("match-timeout")).toHaveTextContent(text);
    expect(screen.queryByTestId("match-clock")).toBeNull();
    expect(screen.getByTestId("rematch")).toBeInTheDocument();
    await tick(0);
  });
});

describe("Mutual timeout", () => {
  it("shows that nobody played, replays the round as attempt 2 and sends moves for that attempt", async () => {
    const world = server(timed(8000, { roundAttempt: 2, stateVersion: 2 }));
    world.on["/moves"] = () => json({ match: { ...world.match, viewerMoveSubmitted: true, viewerMove: "rock", stateVersion: 3 } });
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    expect(phase()).toBe("replay");
    expect(screen.getByTestId("match-replay")).toHaveTextContent("Nobody played, so this round is replayed.");
    expect(screen.getByTestId("match-next-round")).toHaveTextContent("Replay round");
    expect(screen.queryByTestId("round-result")).toBeNull();
    await tick(8200);
    expect(phase()).toBe("choose");
    fireEvent.click(screen.getByRole("button", { name: "Play Rock" }));
    await tick(0);
    expect(world.last("/moves")?.body).toEqual({ move: "rock", round: 1, attempt: 2 });
  });

  it("a cancelled match has no result, no rematch and no moves, and polling stops", async () => {
    const world = server(timed(-9800, { roundAttempt: 2 }));
    render(<OnlineMatch initialMatch={world.match} />);
    world.match = timed(0, {
      status: "cancelled", stateVersion: 5, roundAttempt: 2, cancelReason: "mutual_timeout",
      syncRequired: undefined, roundOpensAt: undefined, roundDeadlineAt: undefined,
    });
    await tick(1500);
    expect(phase()).toBe("cancelled");
    expect(screen.getByTestId("match-cancelled")).toHaveTextContent("does not count as a win, draw or loss");
    expect(screen.queryByTestId("match-result")).toBeNull();
    expect(screen.queryByTestId("rematch")).toBeNull();
    expect(screen.queryByTestId("leave-room")).toBeNull();
    expect(moves()).toBeNull();
    expect(screen.getByTestId("match-back-to-lobby")).toBeInTheDocument();
    const calls = world.calls.length;
    await tick(10_000);
    expect(world.calls.length).toBe(calls);
  });
});

describe("Reconnect and old screens", () => {
  it("reopening during a round shows the time that is left, and the locked move", async () => {
    const world = server(timed(-6000, { viewerMoveSubmitted: true, viewerMove: "paper", stateVersion: 2 }));
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    expect(seconds()).toBe(4);
    expect(screen.getByTestId("match-you-status")).toHaveTextContent("Paper locked");
  });

  it("reopening after the deadline offers no move until the server has answered", async () => {
    const overdue = timed(-60_000);
    const world = server(afterRound1(8000, { rounds: [{ ...round1, timedOutSeat: 2, moves: [round1.moves[0]] }] }));
    render(<OnlineMatch initialMatch={overdue} />);
    expect(phase()).toBe("checking");
    expect(moves()).toBeNull();
    await tick(0);
    expect(phase()).toBe("round-result");
    expect(world.calls[0].url).toContain("/sync");
  });

  it("asks at once when the page becomes visible or is online again", async () => {
    const world = server(timed(-1000));
    render(<OnlineMatch initialMatch={world.match} />);
    await tick(0);
    const calls = world.calls.length;
    act(() => void window.dispatchEvent(new Event("online")));
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await tick(0);
    expect(world.calls.length).toBe(calls + 2);
  });

  it("clock switched off during a match: no countdown, play continues, reads name the page version", async () => {
    const world = server(timed(-1000));
    render(<OnlineMatch initialMatch={world.match} />);
    const off = { syncRequired: undefined, roundOpensAt: undefined, roundDeadlineAt: undefined };
    // Switching off changes no state version: the next poll alone must drop the countdown.
    world.match = { ...world.match, ...off };
    await tick(2000);
    expect(screen.queryByTestId("match-clock")).toBeNull();
    expect(moves()).toBeInTheDocument();
    await tick(2500);
    expect(world.calls.at(-1)).toMatchObject({ url: `/api/online/matches/${MATCH_ID}`, method: "GET", headers: { "x-rps-client": "2" } });
    // A result then stays until this player continues, as without a clock.
    world.match = { ...afterRound1(0), ...off };
    await tick(2500);
    expect(phase()).toBe("round-result");
    fireEvent.click(screen.getByTestId("match-next-round"));
    expect(phase()).toBe("choose");
    expect(world.count("/ready")).toBe(0);
  });

  it("Leave names the match on screen; if another one is running by now, that one is shown and nothing was left", async () => {
    const world = server(timed(-1000));
    const running = timed(3000, { matchId: NEW_MATCH_ID });
    world.on["/leave"] = () => json({ accepted: false, room: { roomId: ROOM_ID, status: "full" }, match: running });
    const onOpenMatch = vi.fn();
    render(<OnlineMatch initialMatch={world.match} onOpenMatch={onOpenMatch} />);
    fireEvent.click(screen.getByTestId("match-back-to-lobby"));
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    await tick(0);
    expect(world.last("/leave")?.body).toEqual({ expectedMatchId: MATCH_ID });
    expect(onOpenMatch).toHaveBeenCalledExactlyOnceWith(running);
  });

  it("Back to Lobby from an old result does not leave a rematch that started elsewhere", async () => {
    const world = server(timed(3000, { matchId: NEW_MATCH_ID }));
    world.on["/rematch"] = () =>
      json({ rematch: { sourceMatchId: MATCH_ID, requestId: null, status: "none", requestedByViewer: null, newMatchId: null, createdAt: null, updatedAt: null } });
    world.on["/leave"] = () => json({ accepted: false, room: { roomId: ROOM_ID, status: "full" }, match: world.match });
    const onOpenMatch = vi.fn();
    render(<RematchPanel matchId={MATCH_ID} roomId={ROOM_ID} onOpenMatch={onOpenMatch} />);
    await tick(0);
    fireEvent.click(screen.getByTestId("match-back-to-lobby"));
    await tick(0);
    expect(world.last("/leave")?.body).toEqual({ expectedMatchId: MATCH_ID });
    expect(onOpenMatch).toHaveBeenCalledTimes(1);
    expect(onOpenMatch.mock.calls[0][0].matchId).toBe(NEW_MATCH_ID);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("an unknown status asks for a reload instead of offering moves", () => {
    server(timed(0));
    render(<OnlineMatch initialMatch={timed(0, { status: "paused" as MatchStateView["status"] })} />);
    expect(screen.getByTestId("match-unsupported")).toHaveTextContent("Reload the page");
    expect(moves()).toBeNull();
  });
});
