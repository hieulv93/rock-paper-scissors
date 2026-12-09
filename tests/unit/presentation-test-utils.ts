import { act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { PRESENTATION_TIMING } from "@/features/game/hooks/use-round-presentation";

/**
 * RPS-011 (§13, §18 A-3): Vitest fake timers for the round presentation, without configuration changes.
 * Testing Library's async wrapper drains with `setTimeout(0)` and only advances it through a global
 * `jest`; the stub routes that call to Vitest's clock. Pair with `restorePresentationTimers()` in afterEach.
 */
export function setupWithFakeTimers() {
  vi.useFakeTimers();
  vi.stubGlobal("jest", { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) });
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}

export function restorePresentationTimers() {
  vi.useRealTimers();
  vi.unstubAllGlobals();
}

/** Advances fake time inside act() so React applies the resulting presentation updates. */
export function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** Runs a presentation started at fake time 0 up to its Result stage, T_result (3.7 s). */
export function finishRoundPresentation() {
  advance(PRESENTATION_TIMING.result);
}

/** RPS-011 V2.0: from T_result through the 2 s Result Hold, so PLAY AGAIN and Back to Home are available. */
export function finishResultHold() {
  advance(PRESENTATION_TIMING.resultHold);
}
