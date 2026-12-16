import { BackToLobby } from "./back-to-lobby";

/** A room, match or account that cannot be shown: the message and the way back to the Lobby. */
export function OnlineErrorScreen({ message, testId }: { message: string; testId?: string }) {
  return (
    <>
      <p role="alert" className="online-error" data-testid={testId}>
        {message}
      </p>
      <BackToLobby testId="error-back-to-lobby" />
    </>
  );
}
