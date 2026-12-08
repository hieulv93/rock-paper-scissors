/**
 * RPS-012 AC-12-06: user-facing copy for failed gameplay actions. The title names the action that failed, and the
 * message is neutral and actionable. Raw technical Controller / Engine messages are never shown to the player
 * (the error code stays available on the alert as `data-error-code` for diagnostics).
 */
export type FailedAction = "move" | "abandon" | "end" | "replay";

export interface ErrorCopy {
  title: string;
  message: string;
}

export const actionErrorCopy: Record<FailedAction, ErrorCopy> = {
  move: {
    title: "That move could not be completed",
    message: "Your move was not played and the score has not changed. Select Retry move to try again.",
  },
  abandon: {
    title: "The match could not be abandoned",
    message: "The match is still in progress. Please try again.",
  },
  end: {
    title: "The match could not be ended",
    message: "The match is still in progress. Please try again.",
  },
  replay: {
    title: "A new match could not be started",
    message: "Please try again, or go back to Home.",
  },
};

export const startErrorCopy: ErrorCopy = {
  title: "Unable to start the match",
  message: "Please go back to Home and try again.",
};
