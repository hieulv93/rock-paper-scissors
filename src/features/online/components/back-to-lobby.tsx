import Link from "next/link";

/**
 * The way back to the Online Lobby on every other Online screen. Plain navigation: no room is left, closed or changed.
 * Next.js preloads only the Lobby's static shell, which holds no player data.
 */
export function BackToLobby({ testId }: { testId: string }) {
  return (
    <Link href="/online" className="online-action online-action--nav" data-testid={testId}>
      Back to Lobby
    </Link>
  );
}
