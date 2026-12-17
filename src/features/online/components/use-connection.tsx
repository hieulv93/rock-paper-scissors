"use client";

import { useCallback, useRef, useState } from "react";

/** One lost request is normal on a mobile network; two in a row are worth telling. */
const FAILURES_SHOWN = 2;

/**
 * Whether the regular requests of an open room or match get through. `report` takes the HTTP status, or null when there
 * was no answer. Any answer about the game itself, also a refusal, proves the connection. Display only: the server alone
 * decides who is connected.
 */
export function useConnection() {
  const failures = useRef(0);
  const [connectionLost, setConnectionLost] = useState(false);
  const report = useCallback((status: number | null) => {
    failures.current = status === null || status >= 500 || status === 429 ? failures.current + 1 : 0;
    setConnectionLost(failures.current >= FAILURES_SHOWN);
  }, []);
  return { connectionLost, report };
}

/** Over the page, so that it moves nothing on the screen. */
export function ConnectionNotice() {
  return (
    <p role="status" className="online-connection" data-testid="connection-lost">
      Connection problem. Trying again…
    </p>
  );
}
