import { BackToLobby } from "./back-to-lobby";
import { NoFooterPageStyle } from "./no-footer-page-style";

/** A room, match or account that cannot be shown: the message and the way back to the Lobby. */
export function OnlineErrorScreen({ message, testId }: { message: string; testId?: string }) {
  return (
    <>
      <NoFooterPageStyle />
      <p role="alert" className="online-error" data-testid={testId}>
        {message}
      </p>
      <BackToLobby testId="error-back-to-lobby" />
    </>
  );
}
