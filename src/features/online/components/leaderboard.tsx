"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { fetchProfile } from "../avatar-client";
import {
  LEADERBOARD_DEFAULT_PAGE_SIZE,
  LEADERBOARD_PAGE_SIZES,
  LEADERBOARD_PATH,
  LEADERBOARD_QUALIFYING_MATCHES,
  fetchLeaderboard,
  formatWinRate,
  isAvatarUrlUsable,
  leaderboardRefreshDelay,
  personalRankPlacement,
  type LeaderboardPage,
  type LeaderboardPageSize,
} from "../leaderboard-client";
import type { LeaderboardPlayerRecord, ProfileView } from "../server-api";
import { leaderboardErrorMessage } from "./messages";
import { ProfileAvatar } from "./profile-avatar";
import { RankBadge } from "./rank-badge";

/** Phone layout breakpoint (same as online.css): phones have no page-size selector, so they use the largest size. */
const PHONE_MEDIA = "(width < 560px)";
const PHONE_PAGE_SIZE: LeaderboardPageSize = 50;

/** Runs in the browser before the first request; on the server (no list rendered) it is the default size. */
function initialPageSize(): LeaderboardPageSize {
  const phone = typeof window !== "undefined" && window.matchMedia?.(PHONE_MEDIA)?.matches;
  return phone ? PHONE_PAGE_SIZE : LEADERBOARD_DEFAULT_PAGE_SIZE;
}

/** Why a request was made (Design V1.1 §11.4): navigation and scheduled refreshes start a new cycle; a retry does not. */
type RequestKind = "navigate" | "scheduled" | "retry";

type Loaded = { key: string; data: LeaderboardPage } | { key: string; error: string };

/**
 * WS-08 WP-05 Online Leaderboard (Technical Design V1.1 §11; the server page has already checked the session).
 * `guest`: the ranking only. No personal statistics are rendered and no Profile is requested.
 *
 * - Reads `GET /api/online/leaderboard`; ranking, qualification and Win Rate come from the server unchanged.
 * - The caller's own statistics come from `currentPlayer`; their Display Name and avatar from the existing Profile
 *   (PO-WS08-12). No list row is marked as the caller's: the response has no identifier (PO-WS08-18).
 * - Signed avatar URLs (§11.4): a scheduled refresh about one minute before the earliest expiry starts a new cycle;
 *   an image that fails shows the default avatar at once and allows at most one image-error retry per entry until the next
 *   scheduled refresh (a new URL does not reset it); errors arriving together share one request. A failed navigation
 *   or scheduled refresh shows an error, never the previous ranking as current, and is not retried automatically.
 */
export function Leaderboard({ fetchImpl, guest = false }: { fetchImpl?: typeof fetch; guest?: boolean } = {}) {
  const ids = useId();
  const headingId = `${ids}-heading`;
  const pageSizeId = `${ids}-page-size`;

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<LeaderboardPageSize>(initialPageSize);
  // Bumped by "Try again": the same page is requested again as a new navigation.
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${page}:${pageSize}:${attempt}`;
  // The latest response and the request it answers. While it answers an older request, the page is loading.
  const [response, setResponse] = useState<Loaded | null>(null);
  // Signed URLs whose image failed: shown as the default avatar until a response brings another URL.
  const [brokenUrls, setBrokenUrls] = useState<ReadonlySet<string>>(() => new Set());
  const [profile, setProfile] = useState<ProfileView | null>(null);
  const [profileAvatarBroken, setProfileAvatarBroken] = useState(false);
  // Horizontal scroll hint for narrow screens: shown only while more columns are hidden to the right.
  const [scrollable, setScrollable] = useState(false);
  const [moreToRight, setMoreToRight] = useState(false);
  const tableWrap = useRef<HTMLDivElement>(null);
  const hintId = `${ids}-scroll-hint`;

  // Only the latest request may update the screen.
  const sequence = useRef(0);
  // Entry positions that already used their image-error retry in the current cycle.
  const retried = useRef(new Set<number>());
  const retryScheduled = useRef(false);

  const load = useCallback(
    async (kind: Exclude<RequestKind, "navigate">, key: string, target: { page: number; pageSize: number }) => {
      const seq = ++sequence.current;
      if (kind === "scheduled") retried.current = new Set();
      const result = await fetchLeaderboard(target.page, target.pageSize, fetchImpl);
      if (seq !== sequence.current) return;
      if (result.ok) {
        setResponse({ key, data: result.leaderboard });
        return;
      }
      // A failed image-error retry keeps the page; its broken avatars stay on the default until the next cycle.
      if (kind === "retry") return;
      setResponse({ key, error: result.code });
    },
    [fetchImpl],
  );

  // Page, page size or "Try again" changed (and first render): fresh data, new cycle.
  useEffect(() => {
    const seq = ++sequence.current;
    retried.current = new Set();
    (async () => {
      const result = await fetchLeaderboard(page, pageSize, fetchImpl);
      if (seq !== sequence.current) return;
      setResponse(result.ok ? { key: requestKey, data: result.leaderboard } : { key: requestKey, error: result.code });
    })();
  }, [fetchImpl, requestKey, page, pageSize]);

  const loading = response?.key !== requestKey;
  // Data stays visible (marked busy) while the next page loads; after a failure nothing stale is shown.
  const data = response && "data" in response ? response.data : null;
  const errorCode = !loading && response && "error" in response ? response.error : null;

  // Scheduled refresh from the latest response's earliest avatar expiry.
  useEffect(() => {
    if (loading || !data) return;
    const delay = leaderboardRefreshDelay(data.entries);
    if (delay === null) return;
    const timer = setTimeout(() => void load("scheduled", requestKey, { page, pageSize }), delay);
    return () => clearTimeout(timer);
  }, [loading, data, load, requestKey, page, pageSize]);

  // The caller's Display Name and avatar for the personal area (Profile API). Optional: statistics never depend on it.
  useEffect(() => {
    if (guest) return;
    let cancelled = false;
    void fetchProfile(fetchImpl).then((result) => {
      if (!cancelled && result.ok) setProfile(result.profile);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchImpl, guest]);

  const onAvatarError = useCallback(
    (position: number, url: string) => {
      setBrokenUrls((previous) => new Set(previous).add(url));
      if (retried.current.has(position)) return;
      retried.current.add(position);
      if (retryScheduled.current) return;
      retryScheduled.current = true;
      // Errors in the same moment share one request (§11.4 #8).
      setTimeout(() => {
        retryScheduled.current = false;
        void load("retry", requestKey, { page, pageSize });
      }, 0);
    },
    [load, requestKey, page, pageSize],
  );

  const totalPages = data?.totalPages ?? 0;

  const measureScroll = useCallback(() => {
    const wrap = tableWrap.current;
    if (!wrap) return;
    const hidden = wrap.scrollWidth - wrap.clientWidth;
    setScrollable(hidden > 1);
    setMoreToRight(hidden > 1 && wrap.scrollLeft < hidden - 1);
  }, []);

  // Re-measure when the frame or the table changes size (rotation, page change, fonts loaded).
  const hasTable = Boolean(data && data.entries.length > 0 && !errorCode);
  useEffect(() => {
    const wrap = tableWrap.current;
    if (!hasTable || !wrap || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measureScroll());
    observer.observe(wrap);
    if (wrap.firstElementChild) observer.observe(wrap.firstElementChild);
    return () => observer.disconnect();
  }, [hasTable, measureScroll]);

  return (
    <section aria-labelledby={headingId} className="online-card leaderboard" data-testid="leaderboard">
      <LeaderboardWidePageStyle />
      <h2 id={headingId} className="online-subheading">
        RPS RANKING
      </h2>

      {/* Also hidden if the session ended meanwhile: the response is then the guest one, without `currentPlayer`. */}
      {!guest && (!data || data.currentPlayer) && (
        <PersonalStats
          player={data?.currentPlayer ?? null}
          placement={data?.currentPlayer ? personalRankPlacement(data.currentPlayer.rank, data.entries) : "unranked"}
          profile={profile}
          profileAvatarBroken={profileAvatarBroken}
          onProfileAvatarError={() => setProfileAvatarBroken(true)}
        />
      )}

      <p className="leaderboard__status" role="status" aria-live="polite" data-testid="leaderboard-status">
        {loading ? (
          data ? (
            `Loading page ${page}…`
          ) : (
            "Loading RPS RANKING…"
          )
        ) : data && data.totalRankedPlayers > 0 && data.entries.length > 0 ? (
          <>
            {/* Hidden on phones, where the pager below already shows the page. */}
            <span className="leaderboard__status-page">{`Page ${data.page} of ${totalPages} · `}</span>
            {`${data.totalRankedPlayers} ranked ${data.totalRankedPlayers === 1 ? "player" : "players"}`}
          </>
        ) : null}
      </p>

      {errorCode ? (
        <div role="alert" className="online-error leaderboard__error" data-testid="leaderboard-error">
          <p>{leaderboardErrorMessage(errorCode)}</p>
          {errorCode === "NOT_AUTHENTICATED" ? (
            <Link href={`/online?next=${encodeURIComponent(LEADERBOARD_PATH)}`} prefetch={false}>
              Sign in
            </Link>
          ) : (
            <button type="button" className="leaderboard__retry" onClick={() => setAttempt((value) => value + 1)}>
              Try again
            </button>
          )}
        </div>
      ) : data && data.totalRankedPlayers === 0 ? (
        <p className="leaderboard__empty" data-testid="leaderboard-empty">
          No one is ranked yet. Players appear here after {LEADERBOARD_QUALIFYING_MATCHES} completed Online matches.
        </p>
      ) : data && data.entries.length === 0 ? (
        <div className="leaderboard__empty" data-testid="leaderboard-past-end">
          <p>There are no players on this page.</p>
          {totalPages > 0 && (
            <button type="button" className="leaderboard__retry" disabled={loading} onClick={() => setPage(totalPages)}>
              Go to the last page
            </button>
          )}
        </div>
      ) : data ? (
        <div className={`leaderboard__table-frame${moreToRight ? " leaderboard__table-frame--more" : ""}`}>
          <p
            className={`leaderboard__scroll-hint${scrollable ? "" : " leaderboard__scroll-hint--none"}`}
            aria-hidden="true"
            data-testid="leaderboard-scroll-hint"
            data-visible={moreToRight ? "true" : "false"}
          >
            Swipe to view more <span className="leaderboard__scroll-arrow">→</span>
          </p>
          <span id={hintId} className="leaderboard__sr-only">
            {scrollable ? "Scroll sideways to see all columns." : ""}
          </span>
          <div
            ref={tableWrap}
            className="leaderboard__table-wrap"
            role="region"
            aria-label="Player standings"
            aria-describedby={hintId}
            tabIndex={0}
            onScroll={measureScroll}
            data-testid="leaderboard-table-wrap"
          >
            <table className="leaderboard__table" aria-busy={loading} data-testid="leaderboard-list">
              <caption className="leaderboard__sr-only">
                Ranked players, page {data.page} of {totalPages}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="leaderboard__col-rank">
                    Rank
                  </th>
                  <th scope="col" className="leaderboard__col-player">
                    Player
                  </th>
                  <NumberHeader short="W" label="Wins" outcome="win" />
                  <NumberHeader short="D" label="Draws" outcome="draw" />
                  <NumberHeader short="L" label="Losses" outcome="lose" />
                  <NumberHeader short="Played" phoneShort="MP" label="Matches played" />
                  <NumberHeader short="Win %" label="Win rate" secondary />
                </tr>
              </thead>
              <tbody>
                {data.entries.map((entry, position) => {
                  const usable = isAvatarUrlUsable(entry) && !brokenUrls.has(entry.avatarUrl!);
                  return (
                    <tr
                      key={`${data.page}-${position}`}
                      className={`leaderboard__row${entry.rank <= 3 ? ` leaderboard__row--rank-${entry.rank}` : ""}`}
                      data-testid="leaderboard-row"
                    >
                      <td className="leaderboard__rank">#{entry.rank}</td>
                      <th scope="row" className="leaderboard__player">
                        <span className="leaderboard__player-inner">
                          <span className="leaderboard__avatar">
                            <ProfileAvatar
                              avatarUrl={usable ? entry.avatarUrl : null}
                              size="small"
                              onError={entry.avatarUrl ? () => onAvatarError(position, entry.avatarUrl!) : undefined}
                            />
                            <RankBadge rank={entry.rank} />
                          </span>
                          <span className="leaderboard__name" title={entry.displayName}>
                            {entry.displayName}
                          </span>
                        </span>
                      </th>
                      <td className="leaderboard__num">{entry.wins}</td>
                      <td className="leaderboard__num">{entry.draws}</td>
                      <td className="leaderboard__num">{entry.losses}</td>
                      <td className="leaderboard__num">{entry.eligibleMatches}</td>
                      <td className="leaderboard__num leaderboard__num--secondary">{formatWinRate(entry.winRate)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <span className="leaderboard__scroll-fade" aria-hidden="true" />
        </div>
      ) : null}

      {data && data.totalRankedPlayers > 0 && (
        <nav className="leaderboard__pagination" aria-label="RPS RANKING pages">
          <button
            type="button"
            className="leaderboard__page-button"
            aria-label="Previous page"
            disabled={loading || page <= 1}
            onClick={() => setPage((value) => Math.max(1, Math.min(value - 1, totalPages)))}
          >
            <PageChevron direction="previous" />
            <span className="leaderboard__page-label">Previous</span>
          </button>
          {/* Phones show the short form (data-short) through CSS; the full text stays for screen readers. */}
          <span className="leaderboard__page-info" data-short={`${page} / ${totalPages}`} data-testid="leaderboard-page-info">
            <span className="leaderboard__page-info-text">
              Page {page} of {totalPages}
            </span>
          </span>
          <button
            type="button"
            className="leaderboard__page-button"
            aria-label="Next page"
            disabled={loading || page >= totalPages}
            onClick={() => setPage((value) => value + 1)}
          >
            <PageChevron direction="next" />
            <span className="leaderboard__page-label">Next</span>
          </button>
          <label className="leaderboard__page-size" htmlFor={pageSizeId}>
            Per page
            <select
              id={pageSizeId}
              value={pageSize}
              disabled={loading}
              onChange={(event) => {
                setPage(1);
                setPageSize(Number(event.target.value) as LeaderboardPageSize);
              }}
            >
              {LEADERBOARD_PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        </nav>
      )}

      <div className="online-lobby__account">
        <Link
          href="/online"
          prefetch={false}
          className="profile-settings__back"
          data-testid="leaderboard-back-to-lobby"
        >
          Back to Online Lobby
        </Link>
      </div>
    </section>
  );
}

/** Wins, Draws, Losses, eligible matches and the display-only Win Rate, labelled for screen readers. */
function Stats({
  player,
}: {
  player: Pick<LeaderboardPlayerRecord, "wins" | "draws" | "losses" | "eligibleMatches" | "winRate">;
}) {
  return (
    <dl className="leaderboard__stats">
      <Stat short="W" label="Wins" value={String(player.wins)} outcome="win" />
      <Stat short="D" label="Draws" value={String(player.draws)} outcome="draw" />
      <Stat short="L" label="Losses" value={String(player.losses)} outcome="lose" />
      <Stat short="Played" phoneShort="MP" label="Matches played" value={String(player.eligibleMatches)} />
      <Stat short="Win rate" phoneShort="Win %" label="Win rate" value={formatWinRate(player.winRate)} secondary />
    </dl>
  );
}

function Stat({
  short,
  phoneShort,
  label,
  value,
  secondary,
  outcome,
}: {
  short: string;
  /** Replaces `short` on phones (online.css), so the statistics fit one row. */
  phoneShort?: string;
  label: string;
  value: string;
  secondary?: boolean;
  /** Wins / Draws / Losses: shown as the result badge (all screen sizes) instead of the short label. */
  outcome?: Outcome;
}) {
  return (
    <div className={`leaderboard__stat${secondary ? " leaderboard__stat--secondary" : ""}`}>
      <dt>
        {outcome ? <ResultBadge outcome={outcome} className="leaderboard__stat-badge" /> : <span aria-hidden="true" data-phone-short={phoneShort}>{short}</span>}
        <span className="leaderboard__sr-only">{label}</span>
      </dt>
      <dd>{value}</dd>
    </div>
  );
}

/** Phones only (online.css): replaces the PREVIOUS / NEXT text. Decorative; the button carries the accessible name. */
function PageChevron({ direction }: { direction: "previous" | "next" }) {
  return (
    <svg className="leaderboard__page-chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d={direction === "previous" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"}
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PersonalStats({
  player,
  placement,
  profile,
  profileAvatarBroken,
  onProfileAvatarError,
}: {
  player: LeaderboardPlayerRecord | null;
  placement: "unranked" | "outside" | "within";
  profile: ProfileView | null;
  profileAvatarBroken: boolean;
  onProfileAvatarError: () => void;
}) {
  const remaining = player ? Math.max(0, LEADERBOARD_QUALIFYING_MATCHES - player.eligibleMatches) : 0;
  return (
    <section className="leaderboard__me" aria-label="Your statistics" data-testid="leaderboard-me">
      <div className="leaderboard__me-identity">
        {profile && (
          <ProfileAvatar
            avatarUrl={profile.avatarUrl && !profileAvatarBroken ? profile.avatarUrl : null}
            size="small"
            onError={onProfileAvatarError}
          />
        )}
        <p className="leaderboard__me-title">
          {profile && (
            <span className="leaderboard__me-name" title={profile.displayName}>
              {profile.displayName}
            </span>
          )}
        </p>
        {player && player.rank !== null && (
          <span className="leaderboard__me-rank" data-testid="leaderboard-me-rank">
            <span className="leaderboard__sr-only">Your rank </span>#{player.rank}
          </span>
        )}
      </div>
      {player ? (
        <>
          <Stats player={player} />
          {player.rank === null ? (
            <p className="leaderboard__me-note" data-testid="leaderboard-me-unranked">
              Not ranked yet
              {remaining > 0
                ? ` · ${remaining} more completed Online ${remaining === 1 ? "match" : "matches"} to rank.`
                : "."}
            </p>
          ) : placement === "outside" ? (
            <p className="leaderboard__me-note" data-testid="leaderboard-me-outside">
              Your rank is not on this page.
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/**
 * A numeric column header: a short visible label (W, D, L…), the full name for screen readers and as a tooltip.
 * W / D / L also carry Computer Mode's Win / Draw / Lose result badge (the Quick Play recent-results circles, reused by
 * their global classes), shown instead of the letter on phones; CSS picks one of the two. Both are decorative: the
 * column's accessible name stays the full name ("Wins", "Draws", "Losses"). `phoneShort` replaces `short` on phones.
 */
function NumberHeader({
  short,
  phoneShort,
  label,
  secondary,
  outcome,
}: {
  short: string;
  phoneShort?: string;
  label: string;
  secondary?: boolean;
  outcome?: Outcome;
}) {
  return (
    <th
      scope="col"
      className={`leaderboard__col-num${secondary ? " leaderboard__col-num--secondary" : ""}${phoneShort ? " leaderboard__col-num--played" : ""}`}
      title={label}
    >
      <span aria-hidden="true" className={outcome ? "leaderboard__col-short" : undefined} data-phone-short={phoneShort}>
        {short}
      </span>
      {outcome && <ResultBadge outcome={outcome} className="leaderboard__col-icon" />}
      <span className="leaderboard__sr-only">{label}</span>
    </th>
  );
}

type Outcome = "win" | "draw" | "lose";
const OUTCOME_LETTER: Record<Outcome, string> = { win: "W", draw: "D", lose: "L" };

/**
 * Computer Mode's Win / Draw / Lose result badge (the Quick Play recent-results circle: green W, orange D, red L),
 * reused by its global classes. Decorative: whoever places it supplies the accessible name (Wins / Draws / Losses).
 */
function ResultBadge({ outcome, className }: { outcome: Outcome; className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`${className} quick-play-session__badge quick-play-session__badge--${outcome}`}
      data-outcome={outcome}
    >
      {OUTCOME_LETTER[outcome]}
    </span>
  );
}

/**
 * Desktop page width for the standings table (34rem → 52rem from 768px), and no "Back to Computer Mode" footer: the card
 * has its own BACK TO ONLINE LOBBY. See LeaderboardWidePageStyle.
 */
export const LEADERBOARD_WIDE_PAGE_CSS =
  "@media (min-width: 768px) { .online-page:has(> .leaderboard) { width: min(100%, 52rem); } } " +
  ".online-page:has(> .leaderboard) > .online-footer { display: none; }";

/**
 * Page-level width rule owned by the Leaderboard, as for Profile Settings: with Cache Components, BACK TO LOBBY keeps
 * this route in the DOM hidden by Activity, and the hidden card would still match `:has()` and widen the Lobby. The
 * callback ref disables the stylesheet while hidden and re-enables it when shown.
 */
function LeaderboardWidePageStyle() {
  return (
    <style
      data-testid="leaderboard-wide-page-style"
      ref={(style) => {
        if (!style) return;
        style.media = "";
        return () => {
          style.media = "not all";
        };
      }}
    >
      {LEADERBOARD_WIDE_PAGE_CSS}
    </style>
  );
}
