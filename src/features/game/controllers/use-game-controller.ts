import {
  abandonMatch,
  completeMatch,
  createMatch,
  playRound,
  startMatch,
  type DomainErrorCode,
  type Match,
  type Move,
  type Round,
} from "@/features/game/engine";
import { chooseComputerMove, createSessionAiMemoryStore, type AiMemory, type AiMemoryStore, type RandomSource } from "@/features/game/ai";
import type { Difficulty, GameMode } from "@/features/game/types/domain";
import { useCallback, useState } from "react";

export type ControllerPhase = "setup" | "active" | "resolving" | "feedback" | "completed" | "error";
export type EntityIdKind = "match" | "round";
export type TimestampKind = "createdAt" | "startedAt" | "playedAt" | "completedAt";

export interface GameRuntimeDependencies {
  createId: (kind: EntityIdKind) => string;
  now: (kind: TimestampKind) => number;
  random: RandomSource;
  /**
   * AI Session Memory. Omitted: a fresh guest, in-memory store owned by this controller (one play session). A future
   * account-backed store can be injected here without changing the controller or the strategies.
   */
  aiMemory?: AiMemoryStore;
}

export interface GameSetup {
  mode: GameMode | null;
  difficulty: Difficulty | null;
}

export interface ControllerError {
  code: string;
  message: string;
}

export interface GameControllerSnapshot {
  phase: ControllerPhase;
  setup: GameSetup;
  match: Match | null;
  latestRound: Round | null;
  error: ControllerError | null;
}

const targetWinsByMode: Record<GameMode, number | null> = {
  single: 1,
  best_of_3: 2,
  best_of_5: 3,
  endless: null,
};

function cloneMatch(match: Match | null): Match | null {
  if (!match) return null;
  return {
    ...match,
    score: { ...match.score },
    rounds: match.rounds.map((round) => ({ ...round })),
  };
}

function cloneSnapshot(snapshot: GameControllerSnapshot): GameControllerSnapshot {
  return {
    ...snapshot,
    setup: { ...snapshot.setup },
    match: cloneMatch(snapshot.match),
    latestRound: snapshot.latestRound ? { ...snapshot.latestRound } : null,
    error: snapshot.error ? { ...snapshot.error } : null,
  };
}

function domainError(error: { code: DomainErrorCode; message: string }): ControllerError {
  return { code: error.code, message: error.message };
}

function unexpectedError(error: unknown): ControllerError {
  if (error && typeof error === "object" && "code" in error && "message" in error) {
    return { code: String(error.code), message: String(error.message) };
  }
  return { code: "CONTROLLER_ERROR", message: error instanceof Error ? error.message : "The game could not be completed." };
}

export interface GameController {
  getState(): GameControllerSnapshot;
  setSetup(setup: GameSetup): GameControllerSnapshot;
  startMatch(): GameControllerSnapshot;
  submitMove(playerMove: Move): GameControllerSnapshot;
  completeEndless(): GameControllerSnapshot;
  abandon(): GameControllerSnapshot;
  retry(): GameControllerSnapshot;
  replay(): GameControllerSnapshot;
  returnToSetup(): GameControllerSnapshot;
  /** The current AI Session Memory (read-only value). */
  getAiMemory(): AiMemory;
  /**
   * Reset Session: starts a fresh guest session by clearing AI Session Memory (exactly once). This is the only action
   * that clears it; PLAY AGAIN, new matches, mode changes and every navigation keep it (PO lifecycle decision).
   * Match state is untouched.
   */
  resetSession(): GameControllerSnapshot;
}

export function createGameController(dependencies: GameRuntimeDependencies, initialSetup: GameSetup = { mode: null, difficulty: null }): GameController {
  let snapshot: GameControllerSnapshot = {
    phase: "setup",
    setup: { ...initialSetup },
    match: null,
    latestRound: null,
    error: null,
  };
  let locked = false;
  let pendingMove: Move | null = null;
  const aiMemory = dependencies.aiMemory ?? createSessionAiMemoryStore();

  const state = (): GameControllerSnapshot => cloneSnapshot(snapshot);

  const fail = (error: ControllerError): GameControllerSnapshot => {
    snapshot = { ...snapshot, phase: "error", error };
    return state();
  };

  const invalidAction = (message: string): GameControllerSnapshot =>
    fail({ code: "INVALID_STATE_TRANSITION", message });

  const withLock = (operation: () => GameControllerSnapshot): GameControllerSnapshot => {
    if (locked) return state();
    locked = true;
    try {
      return operation();
    } catch (error) {
      return fail(unexpectedError(error));
    } finally {
      locked = false;
    }
  };

  const runRound = (playerMove: Move): GameControllerSnapshot => {
    if (!snapshot.match || snapshot.match.status !== "in_progress") {
      return invalidAction("A round can only be played while the match is in progress.");
    }
    pendingMove = playerMove;
    const previousMatch = snapshot.match;
    snapshot = { ...snapshot, phase: "resolving", error: null };
    // The AI sees only rounds completed before this one (session memory), never the current player move.
    const computerMove = chooseComputerMove({
      difficulty: previousMatch.difficulty!,
      memory: aiMemory.read(),
      random: dependencies.random,
    });
    const result = playRound(previousMatch, {
      roundId: dependencies.createId("round"),
      playedAt: dependencies.now("playedAt"),
      playerMove,
      computerMove,
    });
    if (!result.ok) {
      snapshot = { ...snapshot, phase: "error", error: domainError(result.error) };
      return state();
    }
    pendingMove = null;
    // Recorded once, here, when the Engine has accepted the round: presentation timers and re-renders never record.
    const completedRound = result.value.rounds.at(-1);
    if (completedRound) {
      aiMemory.record(completedRound.id, { playerMove: completedRound.playerMove, computerMove: completedRound.computerMove });
    }
    snapshot = {
      ...snapshot,
      phase: result.value.status === "completed" ? "completed" : "feedback",
      match: result.value,
      latestRound: result.value.rounds.at(-1) ?? null,
      error: null,
    };
    return state();
  };

  return {
    getState: state,
    getAiMemory: () => aiMemory.read(),
    resetSession() {
      return withLock(() => {
        aiMemory.reset();
        return state();
      });
    },
    setSetup(setup) {
      return withLock(() => {
        if (snapshot.match && snapshot.match.status === "in_progress") return invalidAction("Setup cannot change during an active match.");
        snapshot = { ...snapshot, setup: { ...setup }, error: null };
        return state();
      });
    },
    startMatch() {
      return withLock(() => {
        if (snapshot.match && snapshot.match.status !== "ready") return invalidAction("A new match can only start from Setup.");
        if (!snapshot.setup.mode || !snapshot.setup.difficulty) return invalidAction("Mode and difficulty must be selected before starting.");
        const created = createMatch({
          id: dependencies.createId("match"),
          createdAt: dependencies.now("createdAt"),
          mode: snapshot.setup.mode,
          difficulty: snapshot.setup.difficulty,
          opponentType: "computer",
          targetWins: targetWinsByMode[snapshot.setup.mode],
        });
        if (!created.ok) return fail(domainError(created.error));
        const started = startMatch(created.value, dependencies.now("startedAt"));
        if (!started.ok) return fail(domainError(started.error));
        pendingMove = null;
        snapshot = { ...snapshot, phase: "active", match: started.value, latestRound: null, error: null };
        return state();
      });
    },
    submitMove(playerMove) {
      return withLock(() => {
        if (snapshot.phase === "error" && pendingMove !== null) {
          return invalidAction("Retry the original move before submitting another move.");
        }
        return runRound(playerMove);
      });
    },
    completeEndless() {
      return withLock(() => {
        if (!snapshot.match || snapshot.match.status !== "in_progress") return invalidAction("Only an active match can be completed.");
        if (snapshot.match.mode !== "endless") return invalidAction("Only Endless matches can be manually completed.");
        const result = completeMatch(snapshot.match, dependencies.now("completedAt"));
        if (!result.ok) return fail(domainError(result.error));
        snapshot = { ...snapshot, phase: "completed", match: result.value, error: null };
        return state();
      });
    },
    abandon() {
      return withLock(() => {
        if (!snapshot.match || snapshot.match.status !== "in_progress") return invalidAction("Only an active match can be abandoned.");
        const result = abandonMatch(snapshot.match, dependencies.now("completedAt"));
        if (!result.ok) return fail(domainError(result.error));
        snapshot = { ...snapshot, phase: "completed", match: result.value, error: null };
        return state();
      });
    },
    retry() {
      return withLock(() => {
        if (snapshot.phase !== "error" || !snapshot.match || snapshot.match.status !== "in_progress" || !pendingMove) {
          return invalidAction("There is no failed round to retry.");
        }
        return runRound(pendingMove);
      });
    },
    replay() {
      return withLock(() => {
        if (!snapshot.match || (snapshot.match.status !== "completed" && snapshot.match.status !== "abandoned")) {
          return invalidAction("Replay is available after a finished match.");
        }
        if (!snapshot.setup.mode || !snapshot.setup.difficulty) return invalidAction("Mode and difficulty must be selected before replay.");
        const created = createMatch({
          id: dependencies.createId("match"),
          createdAt: dependencies.now("createdAt"),
          mode: snapshot.setup.mode,
          difficulty: snapshot.setup.difficulty,
          opponentType: "computer",
          targetWins: targetWinsByMode[snapshot.setup.mode],
        });
        if (!created.ok) return fail(domainError(created.error));
        const started = startMatch(created.value, dependencies.now("startedAt"));
        if (!started.ok) return fail(domainError(started.error));
        snapshot = { ...snapshot, match: started.value, latestRound: null, phase: "active", error: null };
        pendingMove = null;
        return state();
      });
    },
    returnToSetup() {
      return withLock(() => {
        if (snapshot.match && snapshot.match.status === "in_progress") return invalidAction("Return to Setup is available after the match ends.");
        snapshot = { ...snapshot, match: null, latestRound: null, phase: "setup", error: null };
        pendingMove = null;
        return state();
      });
    },
  };
}

function createBrowserDependencies(): GameRuntimeDependencies {
  let sequence = 0;
  return {
    createId(kind) { sequence += 1; return `${kind}-${Date.now()}-${sequence}`; },
    now: () => Date.now(),
    random: Math.random,
  };
}

/** React adapter for the accepted controller; game transitions remain in createGameController. */
export function useGameController(initialSetup: GameSetup = { mode: null, difficulty: null }) {
  const [controller] = useState<GameController>(() => createGameController(createBrowserDependencies(), initialSetup));
  const [snapshot, setSnapshot] = useState<GameControllerSnapshot>(() => controller.getState());
  const update = useCallback((operation: (controller: GameController) => GameControllerSnapshot) => {
    setSnapshot(operation(controller));
  }, [controller]);
  return {
    ...snapshot,
    setSetup: (setup: GameSetup) => update((controller) => controller.setSetup(setup)),
    startMatch: () => update((controller) => controller.startMatch()),
    submitMove: (move: Move) => update((controller) => controller.submitMove(move)),
    completeEndless: () => update((controller) => controller.completeEndless()),
    abandon: () => update((controller) => controller.abandon()),
    retry: () => update((controller) => controller.retry()),
    replay: () => update((controller) => controller.replay()),
    returnToSetup: () => update((controller) => controller.returnToSetup()),
    resetSession: () => update((controller) => controller.resetSession()),
  };
}

