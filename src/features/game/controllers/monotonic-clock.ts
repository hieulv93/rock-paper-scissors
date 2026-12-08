/**
 * RPS-012 D-03: a non-decreasing runtime clock.
 *
 * The browser wall clock (`Date.now()`) can step backwards (manual change, NTP correction, sleep / resume).
 * The Engine correctly rejects timestamps that precede earlier match timestamps, so a backward step used to
 * leave an active match unable to play, retry, abandon or end. This clock returns the larger of the source time
 * and the last value it returned, so runtime timestamps never decrease. Engine validation is unchanged.
 *
 * Deterministic and pure apart from the injected source. A non-finite source value is passed through unchanged,
 * so the Engine still reports an invalid timestamp instead of it being hidden here.
 */
export function createMonotonicClock(read: () => number): () => number {
  let last = Number.NEGATIVE_INFINITY;
  return () => {
    const value = read();
    if (!Number.isFinite(value)) return value;
    last = Math.max(last, value);
    return last;
  };
}
