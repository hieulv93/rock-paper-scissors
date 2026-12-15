"use client";

/**
 * Hides the page footer ("Back to Computer Mode") while the calling screen is shown: the link belongs to the Online
 * Lobby (/online) only. Profile Settings and the Leaderboard do the same in their own page styles. Only "Online is not
 * configured" keeps the footer: there is no Lobby to go back to.
 *
 * Cache Components keeps a route in the DOM hidden by Activity after leaving it, so the callback ref disables the
 * stylesheet while hidden; the Lobby keeps its footer.
 */
export function NoFooterPageStyle() {
  return (
    <style
      data-testid="no-footer-page-style"
      ref={(style) => {
        if (!style) return;
        style.media = "";
        return () => {
          style.media = "not all";
        };
      }}
    >
      {".online-page > .online-footer { display: none; }"}
    </style>
  );
}
