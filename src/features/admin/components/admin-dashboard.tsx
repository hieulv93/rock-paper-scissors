import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { createServerSupabase } from "@/features/online/supabase/server";
import { ADMIN_HOME_PATH, ONLINE_HOME_PATH } from "@/features/online/redirect";
import {
  getAdminDashboard,
  getAdminLive,
  type AdminDashboard as DashboardData,
  type AdminLive,
  type AdminResult,
} from "../admin-api";
import { ADMIN_RANGES, ADMIN_RANGE_LABELS, ADMIN_TIME_ZONE, DEFAULT_ADMIN_RANGE, parseAdminRange, type AdminRange } from "../admin-range";
import { bucketLabel, formatAsOf, formatCount, formatRate, PERIOD_DESCRIPTIONS, unitLabel } from "../format";
import { ColumnChart } from "./column-chart";
import { RefreshButton } from "./refresh-button";

type AdminDashboardProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function adminPath(range: AdminRange): string {
  return range === DEFAULT_ADMIN_RANGE ? ADMIN_HOME_PATH : `${ADMIN_HOME_PATH}?range=${range}`;
}

/**
 * Admin Dashboard (PO approved 2026-12-24). Authorization is decided by the database on every request: both dashboard
 * functions check rps_admins first and answer ADMIN_REQUIRED to anybody else. This page only reacts to that answer:
 *  - signed out → the Online sign-in, returning here afterwards (safeNextPath accepts /admin);
 *  - signed in but not an Admin, or the migration not applied → "page not found", with nothing about the dashboard;
 *  - an Admin → the dashboard. The session is the player's own; no service-role key is used.
 */
export async function AdminDashboard({ searchParams }: AdminDashboardProps) {
  const params = await searchParams;
  const range = parseAdminRange(typeof params.range === "string" ? params.range : undefined);

  const supabase = await createServerSupabase();
  if (!supabase) notFound();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`${ONLINE_HOME_PATH}?next=${encodeURIComponent(adminPath(range))}`);

  // Two independent, read-only aggregate calls, in parallel (no per-row or per-section round trips).
  const [dashboard, live] = await Promise.all([getAdminDashboard(supabase, range), getAdminLive(supabase)]);
  const refused = [dashboard, live].some((r) => !r.ok && (r.code === "FORBIDDEN" || r.code === "NOT_INSTALLED"));
  if (refused) {
    if ([dashboard, live].some((r) => !r.ok && r.code === "NOT_INSTALLED")) {
      console.warn("[admin] the dashboard functions are not installed (migration 20261228000000 not applied)");
    }
    notFound();
  }

  return (
    <div className="admin-layout" data-testid="admin-dashboard">
      <AdminSidebar />
      <main className="admin-main">
        <header id="overview" className="admin-header">
          <div>
            <h1 className="admin-title">Dashboard overview</h1>
            <p className="admin-muted">
              {ADMIN_RANGE_LABELS[range]}: {PERIOD_DESCRIPTIONS[range]}. Times in {ADMIN_TIME_ZONE} (UTC+7).
              {dashboard.ok ? <> Data as of {formatAsOf(dashboard.data.generatedAt)}.</> : null}
            </p>
          </div>
          <div className="admin-header__actions">
            <RangeFilter range={range} />
            <RefreshButton />
          </div>
        </header>

        <Section id="users" title="Users">
          <Loaded result={dashboard}>{(data) => <UserAnalytics data={data} />}</Loaded>
        </Section>
        <Section id="games" title="Online matches">
          <Loaded result={dashboard}>{(data) => <GameAnalytics data={data} />}</Loaded>
        </Section>
        <Section id="live" title="Live activity">
          <Loaded result={live}>{(data) => <LiveMonitoring data={data} />}</Loaded>
        </Section>
        <Section id="not-tracked" title="Not tracked yet">
          <NotTracked />
        </Section>
      </main>
    </div>
  );
}

function AdminSidebar() {
  const items = [
    ["#overview", "Overview"],
    ["#users", "Users"],
    ["#games", "Online matches"],
    ["#live", "Live activity"],
    ["#not-tracked", "Not tracked yet"],
  ] as const;
  return (
    <aside className="admin-sidebar">
      <p className="admin-sidebar__brand">
        RPS ARENA <span>Admin</span>
      </p>
      <nav aria-label="Admin" className="admin-sidebar__nav">
        {items.map(([href, label]) => (
          <a key={href} href={href}>
            {label}
          </a>
        ))}
      </nav>
      <div className="admin-sidebar__footer">
        <Link href={ONLINE_HOME_PATH} prefetch={false}>
          Back to Online
        </Link>
        <form method="post" action="/auth/sign-out">
          <button type="submit" className="admin-link-button">
            Sign out
          </button>
        </form>
      </div>
    </aside>
  );
}

function RangeFilter({ range }: { range: AdminRange }) {
  return (
    <nav aria-label="Period" className="admin-range">
      {ADMIN_RANGES.map((r) => (
        <Link
          key={r}
          href={adminPath(r)}
          prefetch={false}
          scroll={false}
          aria-current={r === range ? "page" : undefined}
          className="admin-range__option"
        >
          {ADMIN_RANGE_LABELS[r]}
        </Link>
      ))}
    </nav>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="admin-section">
      <h2 id={`${id}-heading`} className="admin-section__title">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Error state of one section: the others still show. No database text reaches the page. */
function Loaded<T>({ result, children }: { result: AdminResult<T>; children: (data: T) => ReactNode }) {
  if (result.ok) return children(result.data);
  return (
    <p role="alert" className="admin-error" data-testid="admin-section-error">
      These figures could not be loaded. Try Refresh; if it keeps failing, check the server log for &quot;[admin-rpc]&quot;.
    </p>
  );
}

function Kpi({ label, value, note, testId }: { label: string; value: string; note: string; testId?: string }) {
  return (
    <div className="admin-kpi" data-testid={testId}>
      <dt className="admin-kpi__label">{label}</dt>
      <dd className="admin-kpi__value">{value}</dd>
      <dd className="admin-kpi__note">{note}</dd>
    </div>
  );
}

function UserAnalytics({ data }: { data: DashboardData }) {
  const labels = data.series.map((p) => bucketLabel(p.bucket, data.unit));
  return (
    <>
      <dl className="admin-kpis">
        <Kpi
          label="Registered Users"
          value={formatCount(data.users.registeredTotal)}
          note="All time. Created at the first Online sign-in."
          testId="kpi-registered"
        />
        <Kpi
          label="New Registered Users"
          value={formatCount(data.users.newInPeriod)}
          note={`Registered ${PERIOD_DESCRIPTIONS[data.range]}.`}
          testId="kpi-new-users"
        />
        <Kpi
          label="Players in Online matches"
          value={formatCount(data.users.matchParticipantsInPeriod)}
          note="Different players who played an Online match that was created in this period and started."
          testId="kpi-participants"
        />
      </dl>
      <div className="admin-charts">
        <ColumnChart
          title={`New Registered Users ${unitLabel(data.unit)}`}
          series={[{ name: "New users", tone: 1 }]}
          points={data.series.map((p, i) => ({ label: labels[i], values: [p.newUsers] }))}
          emptyText="No new registrations in this period."
        />
        <ColumnChart
          title={`Players in Online matches ${unitLabel(data.unit)}`}
          series={[{ name: "Players", tone: 1 }]}
          points={data.series.map((p, i) => ({ label: labels[i], values: [p.matchParticipants] }))}
          emptyText="Nobody played an Online match in this period."
        />
      </div>
    </>
  );
}

function GameAnalytics({ data }: { data: DashboardData }) {
  const m = data.matches;
  const labels = data.series.map((p) => bucketLabel(p.bucket, data.unit));
  const sources = [
    ["Quick Match", m.bySource.quick_match],
    ["Private Room", m.bySource.private_room],
  ] as const;
  return (
    <>
      <p className="admin-muted">
        Online matches created {PERIOD_DESCRIPTIONS[data.range]}, by their status now. Computer Mode is not recorded (see
        Not tracked yet).
      </p>
      <dl className="admin-kpis">
        <Kpi label="Online matches" value={formatCount(m.total)} note="Created in this period." testId="kpi-matches" />
        <Kpi label="Completed" value={formatCount(m.completed)} note="Finished with a result." testId="kpi-completed" />
        <Kpi label="Cancelled" value={formatCount(m.cancelled)} note="Ended without a result (both players missed)." testId="kpi-cancelled" />
        <Kpi label="In progress" value={formatCount(m.inProgress)} note="Not finished yet; not counted as results." testId="kpi-in-progress" />
        <Kpi
          label="Completion rate"
          value={formatRate(m.completionRate)}
          note="Completed ÷ (completed + cancelled). Matches in progress are left out."
          testId="kpi-completion-rate"
        />
      </dl>
      <div className="admin-charts">
        <ColumnChart
          title={`Online matches ${unitLabel(data.unit)}, by status now`}
          series={[
            { name: "Completed", tone: 1 },
            { name: "Cancelled", tone: 2 },
            { name: "In progress", tone: 3 },
          ]}
          points={data.series.map((p, i) => ({
            label: labels[i],
            values: [p.matchesCompleted, p.matchesCancelled, Math.max(0, p.matchesCreated - p.matchesCompleted - p.matchesCancelled)],
          }))}
          emptyText="No Online match was created in this period."
        />
      </div>
      <div className="admin-tables">
        <table className="admin-table" data-testid="admin-by-mode">
          <caption>By mode</caption>
          <thead>
            <tr>
              <th scope="col">Mode</th>
              <th scope="col">Matches</th>
              <th scope="col">Completed</th>
              <th scope="col">Cancelled</th>
              <th scope="col">In progress</th>
            </tr>
          </thead>
          <tbody>
            {sources.map(([label, c]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{formatCount(c.total)}</td>
                <td>{formatCount(c.completed)}</td>
                <td>{formatCount(c.cancelled)}</td>
                <td>{formatCount(c.inProgress)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="admin-table" data-testid="admin-results">
          <caption>Results of completed matches</caption>
          <tbody>
            <tr>
              <th scope="row">Won by a player</th>
              <td>{formatCount(m.decided)}</td>
            </tr>
            <tr>
              <th scope="row">Draws</th>
              <td>{formatCount(m.draws)}</td>
            </tr>
            <tr>
              <th scope="row">Player results</th>
              <td>
                {formatCount(m.decided)} wins · {formatCount(m.decided)} losses · {formatCount(m.draws * 2)} draws
              </td>
            </tr>
            <tr>
              <th scope="row">Played to the end</th>
              <td>{formatCount(m.endReasons.normal)}</td>
            </tr>
            <tr>
              <th scope="row">Won because a player left</th>
              <td>{formatCount(m.endReasons.forfeit)}</td>
            </tr>
            <tr>
              <th scope="row">Won on move timeouts</th>
              <td>{formatCount(m.endReasons.timeout)}</td>
            </tr>
          </tbody>
        </table>
        <table className="admin-table" data-testid="admin-formats">
          <caption>Match format (all matches in the period)</caption>
          <tbody>
            <tr>
              <th scope="row">Single Round</th>
              <td>{formatCount(m.formats.single)}</td>
            </tr>
            <tr>
              <th scope="row">Best of 3</th>
              <td>{formatCount(m.formats.best_of_3)}</td>
            </tr>
            <tr>
              <th scope="row">Best of 5</th>
              <td>{formatCount(m.formats.best_of_5)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

function LiveMonitoring({ data }: { data: AdminLive }) {
  const rooms = data.rooms.waiting + data.rooms.full;
  const matches = data.matches.ready + data.matches.inProgress;
  const searches = data.quickMatch.searching + data.quickMatch.paired;
  return (
    <>
      <p className="admin-muted">
        From the game records as of {formatAsOf(data.generatedAt)}, not from connection presence. It counts players who
        are in an open room, a live match or the Quick Match queue; a player who just has the site open is not counted.
      </p>
      <dl className="admin-kpis">
        <Kpi
          label="Players in rooms, matches or the queue"
          value={formatCount(data.playersInPlay)}
          note="Different players, now."
          testId="kpi-players-in-play"
        />
        <Kpi label="Open Private Rooms" value={formatCount(rooms)} note={`${formatCount(data.rooms.waiting)} waiting · ${formatCount(data.rooms.full)} with two players`} testId="kpi-open-rooms" />
        <Kpi label="Live matches" value={formatCount(matches)} note={`${formatCount(data.matches.ready)} getting ready · ${formatCount(data.matches.inProgress)} playing`} testId="kpi-live-matches" />
        <Kpi label="Quick Match searches" value={formatCount(searches)} note={`${formatCount(data.quickMatch.searching)} searching · ${formatCount(data.quickMatch.paired)} paired`} testId="kpi-queue" />
      </dl>
      {data.rooms.overdue > 0 || data.matches.untimed > 0 ? (
        <p className="admin-note" data-testid="admin-live-cleanup">
          Waiting for clean-up, not counted above:{" "}
          {[
            data.rooms.overdue > 0
              ? `${formatCount(data.rooms.overdue)} room(s) past their expiry, closed by the next sweep (every minute)`
              : null,
            data.matches.untimed > 0 ? `${formatCount(data.matches.untimed)} old match(es) from before the match clock` : null,
          ]
            .filter(Boolean)
            .join("; ")}
          .
        </p>
      ) : null}
    </>
  );
}

function NotTracked() {
  const rows = [
    ["Website visits, unique visitors, traffic sources, access times", "No visit tracking exists; the Privacy Policy states that no analytics trackers are used. Deferred by the PO."],
    ["Computer Mode matches and game plays", "Computer Mode runs only in the browser and records nothing. Deferred by the PO."],
    ["Logins over time", "No login event is recorded, only the first sign-in (registration)."],
    ["Online presence (players with the site open)", "Presence is live-only and never stored; the live figures above use game records instead."],
    ["Platform (Web, iOS, Android) and geography", "Everything today is Web; no location is collected. Not in Phase 1."],
  ] as const;
  return (
    <ul className="admin-not-tracked" data-testid="admin-not-tracked">
      {rows.map(([metric, reason]) => (
        <li key={metric}>
          <strong>{metric}</strong>
          <span>{reason}</span>
        </li>
      ))}
    </ul>
  );
}
