import { useCallback, useEffect, useRef, useState } from "react";
import type { MatchScore, MatchStatus, Round } from "@/features/game/types/domain";

/**
 * RPS-011 §3 round presentation timeline (ms from the moment the Controller resolved the round).
 * The reveal is fixed at 3.0 s; the battle effect uses the PO default of 700 ms (§18 A-1).
 */
export const PRESENTATION_TIMING = {
  readyEnd: 500,
  beats: [500, 1333, 2167] as const,
  reveal: 3000,
  battleEffect: 700,
  result: 3700,
} as const;

/** `idle`: no presentation pending (settled values are shown). */
export type PresentationStage = "idle" | "ready" | "rhythm" | "battle";
export type CountdownBeat = 3 | 2 | 1;

interface SettledView {
  round: Round | null;
  score: MatchScore;
  status: MatchStatus;
}

interface StageState {
  roundId: string;
  stage: Exclude<PresentationStage, "idle">;
  beat: CountdownBeat | null;
}

export interface RoundPresentationInput {
  latestRound: Round | null;
  score: MatchScore;
  status: MatchStatus;
}

export interface RoundPresentation {
  /** True while a resolved round is being presented (input must be locked). */
  presenting: boolean;
  stage: PresentationStage;
  beat: CountdownBeat | null;
  /** The round whose moves are being presented, or null when idle. */
  presentedRound: Round | null;
  /** Values to display: the last settled values while presenting, otherwise the current ones. */
  visibleRound: Round | null;
  visibleScore: MatchScore;
  visibleStatus: MatchStatus;
  /** Id of the last round whose presentation ran to completion (not cancelled). */
  completedRoundId: string | null;
  /** Cancels the active presentation immediately (Abandon / End / Replay / Return to setup). */
  cancel: () => void;
}

function sameSettled(a: SettledView, b: SettledView) {
  return (
    a.round?.id === b.round?.id &&
    a.status === b.status &&
    a.score.playerWins === b.score.playerWins &&
    a.score.computerWins === b.score.computerWins &&
    a.score.draws === b.score.draws
  );
}

/**
 * Presentation-only timing for RPS-011. Reads resolved Controller values and never resolves,
 * scores or mutates game state. State is keyed to the existing `Round.id`.
 */
export function useRoundPresentation({ latestRound, score, status }: RoundPresentationInput): RoundPresentation {
  // A round already present at mount is treated as settled (it is not replayed).
  const [finishedRoundId, setFinishedRoundId] = useState<string | null>(() => latestRound?.id ?? null);
  const [completedRoundId, setCompletedRoundId] = useState<string | null>(null);
  const [stageState, setStageState] = useState<StageState | null>(null);
  const current: SettledView = { round: latestRound, score, status };
  const [settled, setSettled] = useState<SettledView>(current);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Decided during render so the new score is never shown, even for one frame (§6).
  const presentingId = latestRound && latestRound.id !== finishedRoundId ? latestRound.id : null;
  const presenting = presentingId !== null;

  // While nothing is presenting, the settled view follows the Controller snapshot.
  if (!presenting && !sameSettled(settled, current)) setSettled(current);

  const clearTimers = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  useEffect(() => {
    if (!presentingId) return;
    const at = (ms: number, run: () => void) => timers.current.push(setTimeout(run, ms));
    const [beat3, beat2, beat1] = PRESENTATION_TIMING.beats;
    at(beat3, () => setStageState({ roundId: presentingId, stage: "rhythm", beat: 3 }));
    at(beat2, () => setStageState({ roundId: presentingId, stage: "rhythm", beat: 2 }));
    at(beat1, () => setStageState({ roundId: presentingId, stage: "rhythm", beat: 1 }));
    at(PRESENTATION_TIMING.reveal, () => setStageState({ roundId: presentingId, stage: "battle", beat: null }));
    at(PRESENTATION_TIMING.result, () => {
      timers.current = [];
      setFinishedRoundId(presentingId);
      setCompletedRoundId(presentingId);
    });
    // New round, cancellation and unmount all clear the pending timers (§7, AC-13, AC-15).
    return clearTimers;
  }, [presentingId, clearTimers]);

  const cancel = useCallback(() => {
    clearTimers();
    if (presentingId) setFinishedRoundId(presentingId);
  }, [clearTimers, presentingId]);

  // Stage state from another round is ignored, so a stale callback can never apply (AC-13).
  const active = presenting && stageState?.roundId === presentingId ? stageState : null;
  const stage: PresentationStage = presenting ? (active?.stage ?? "ready") : "idle";
  const view = presenting ? settled : current;

  return {
    presenting,
    stage,
    beat: active?.beat ?? null,
    presentedRound: presenting ? latestRound : null,
    visibleRound: view.round,
    visibleScore: view.score,
    visibleStatus: view.status,
    completedRoundId,
    cancel,
  };
}
