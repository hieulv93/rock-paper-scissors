"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { nextClockOffset, type ClockOffset } from "../match-clock";

/** The countdown is re-read from the clock this often; the shown second never lags visibly. */
const CLOCK_TICK_MS = 200;

/**
 * Estimated server time for countdowns (display only). `observe` takes every server answer; until the first one the
 * time is the one the state was read at, so the server and the first browser render agree.
 */
export function useServerTime(initialServerNow: string | undefined, running: boolean) {
  const [now, setNow] = useState<number | null>(() => (initialServerNow ? Date.parse(initialServerNow) : null));
  const offset = useRef<ClockOffset | null>(null);

  const observe = useCallback((serverNow: string | undefined, sentAt: number | null) => {
    if (!serverNow) return;
    offset.current = nextClockOffset(offset.current, serverNow, sentAt, Date.now());
    if (offset.current) setNow(Date.now() + offset.current.ms);
  }, []);

  useEffect(() => {
    if (!running) return;
    if (!offset.current && initialServerNow) offset.current = nextClockOffset(null, initialServerNow, null, Date.now());
    const timer = window.setInterval(() => {
      if (offset.current) setNow(Date.now() + offset.current.ms);
    }, CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, [initialServerNow, running]);

  return { now, observe };
}
