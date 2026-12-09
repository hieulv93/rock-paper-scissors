import { useCallback, useEffect, useRef, useState } from "react";
import type { MatchScore, MatchStatus, Round } from "@/features/game/types/domain";

/**
 * Round presentation timeline in ms from the moment the Controller resolved the round (T0).
 * RPS-011 V1.0 §3, reused by RPS-011 V2.0 §6: reveal at 3.0 s, then the battle effect, now fixed at 2,500 ms
 * (PO change to the Quick Play V2.0 timing; previously 700 ms, OP-QP-10). The result is shown when the effect
 * ends: T_result = reveal + effect = 5,500 ms. PO change (replacing the 2,000 ms Result Hold of V2.0 §7 /
 * QP-16): PLAY AGAIN and Back to Home appear and are usable at T_result itself, in the same render as the result
 * (resultHold 0, T_actions = 5,500 ms). Nothing navigates, starts a round or hides the result automatically.
 * The CSS effect animations (globals.css, --animate-rps-effect-*) run for the same 2,500 ms.
 */
export const PRESENTATION_TIMING = {
  readyEnd: 500,
  beats: [500, 1333, 2167] as const,
  reveal: 3000,
  battleEffect: 2500,
  result: 5500,
  resultHold: 0,
  actions: 5500,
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
  /** V2.0 §7: true once the result of the latest round is shown (from T_result on; never hidden by a timer). */
  resultShown: boolean;
  /** V2.0 §7 RH-03: true from T_actions = T_result + 2,000 ms on, for the latest round only. */
  actionsAvailable: boolean;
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
 * Presentation-only timing (RPS-011). Reads resolved Controller values and never resolves, scores, navigates
 * or mutates game state: its timers only change what is visible or available (V2.0 RH-05). State is keyed to
 * the existing `Round.id`, so a callback from an earlier round can never apply to a later one.
 */
export function useRoundPresentation({ latestRound, score, status }: RoundPresentationInput): RoundPresentation {
  // A round already present at mount is treated as settled (it is not replayed; its actions are available).
  const [finishedRoundId, setFinishedRoundId] = useState<string | null>(() => latestRound?.id ?? null);
  const [completedRoundId, setCompletedRoundId] = useState<string | null>(null);
  const [actionsRoundId, setActionsRoundId] = useState<string | null>(() => latestRound?.id ?? null);
  const [stageState, setStageState] = useState<StageState | null>(null);
  const current: SettledView = { round: latestRound, score, status };
  const [settled, setSettled] = useState<SettledView>(current);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // The Result Hold timer outlives the stage timers: it is scheduled at T_result, after they have finished.
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Decided during render so nothing of the new round is shown, even for one frame, before its stage.
  const presentingId = latestRound && latestRound.id !== finishedRoundId ? latestRound.id : null;
  const presenting = presentingId !== null;

  // While nothing is presenting, the settled view follows the Controller snapshot.
  if (!presenting && !sameSettled(settled, current)) setSettled(current);

  const clearTimers = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  const clearHoldTimer = useCallback(() => {
    if (holdTimer.current !== null) clearTimeout(holdTimer.current);
    holdTimer.current = null;
  }, []);

  useEffect(() => {
    if (!presentingId) return;
    clearHoldTimer();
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
      // T_actions is derived from T_result: resultHold ms after the result is shown. With no hold (PO change) the
      // actions are enabled in this same callback, so they render together with the result, not one tick later.
      if (PRESENTATION_TIMING.resultHold <= 0) {
        setActionsRoundId(presentingId);
        return;
      }
      holdTimer.current = setTimeout(() => {
        holdTimer.current = null;
        setActionsRoundId(presentingId);
      }, PRESENTATION_TIMING.resultHold);
    });
    // A new round and unmount clear the pending stage timers.
    return clearTimers;
  }, [presentingId, clearTimers, clearHoldTimer]);

  // Unmount clears the Result Hold timer too (V2.0 RH-07).
  useEffect(() => clearHoldTimer, [clearHoldTimer]);

  const cancel = useCallback(() => {
    clearTimers();
    clearHoldTimer();
    if (presentingId) setFinishedRoundId(presentingId);
  }, [clearTimers, clearHoldTimer, presentingId]);

  // Stage state from another round is ignored, so a stale callback can never apply.
  const active = presenting && stageState?.roundId === presentingId ? stageState : null;
  const stage: PresentationStage = presenting ? (active?.stage ?? "ready") : "idle";
  const view = presenting ? settled : current;
  const latestId = latestRound?.id ?? null;

  return {
    presenting,
    stage,
    beat: active?.beat ?? null,
    presentedRound: presenting ? latestRound : null,
    visibleRound: view.round,
    visibleScore: view.score,
    visibleStatus: view.status,
    completedRoundId,
    resultShown: latestId !== null && !presenting,
    actionsAvailable: latestId !== null && !presenting && actionsRoundId === latestId,
    cancel,
  };
}
