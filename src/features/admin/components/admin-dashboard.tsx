import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ADMIN_HOME_PATH } from "@/features/online/redirect";
import {
  getAdminDashboard,
  getAdminLive,
  type AdminDashboard as DashboardData,
  type AdminLive,
  type AdminResult,
} from "../admin-api";
import {
  ADMIN_PLATFORMS,
  ADMIN_PLATFORM_DESCRIPTIONS,
  ADMIN_PLATFORM_LABELS,
  DEFAULT_ADMIN_PLATFORM,
  isPlatformAvailable,
  parseAdminPlatform,
  type AdminPlatform,
} from "../admin-platform";
import { ADMIN_RANGES, ADMIN_RANGE_LABELS, ADMIN_TIME_ZONE, DEFAULT_ADMIN_RANGE, parseAdminRange, type AdminRange } from "../admin-range";
import { getAdminSession } from "../admin-session";
import { ADMIN_USERS_PATH } from "../admin-users";
import { bucketLabel, formatAsOf, formatCount, formatRate, PERIOD_DESCRIPTIONS, unitLabel } from "../format";
// The Admin area is in Vietnamese (PO 2026-12-25). Product and mode names keep their in-game English in brackets.
import { AdminFrame } from "./admin-frame";
import { ColumnChart } from "./column-chart";
import { DonutChart } from "./donut-chart";
import { RefreshButton } from "./refresh-button";

type AdminDashboardProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** The dashboard URL for a period and a platform perspective; defaults are left out, so plain /admin is 7 Days, Overall. */
function adminPath(range: AdminRange, platform: AdminPlatform = DEFAULT_ADMIN_PLATFORM): string {
  const query = new URLSearchParams();
  if (range !== DEFAULT_ADMIN_RANGE) query.set("range", range);
  if (platform !== DEFAULT_ADMIN_PLATFORM) query.set("platform", platform);
  const text = query.toString();
  return text ? `${ADMIN_HOME_PATH}?${text}` : ADMIN_HOME_PATH;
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
  const platform = parseAdminPlatform(typeof params.platform === "string" ? params.platform : undefined);

  const { supabase, email } = await getAdminSession(adminPath(range, platform));

  // Two independent, read-only aggregate calls, in parallel (no per-row or per-section round trips).
  const [dashboard, live] = await Promise.all([getAdminDashboard(supabase, range), getAdminLive(supabase)]);
  const refused = [dashboard, live].some((r) => !r.ok && (r.code === "FORBIDDEN" || r.code === "NOT_INSTALLED"));
  if (refused) {
    if ([dashboard, live].some((r) => !r.ok && r.code === "NOT_INSTALLED")) {
      console.warn("[admin] the dashboard functions are not installed (migration 20261228000000 not applied)");
    }
    notFound();
  }

  const available = isPlatformAvailable(platform);
  return (
    <AdminFrame current="dashboard" email={email} testId="admin-dashboard" sectionLinks={available}>
      <header id="overview" className="admin-header">
        <PlatformSwitch range={range} platform={platform} />
        <div className="admin-header__row">
          <div>
            <h1 className="admin-title">Tổng quan</h1>
            <p className="admin-muted" data-testid="admin-perspective">
              <strong>
                {ADMIN_PLATFORM_LABELS[platform]}: {ADMIN_PLATFORM_DESCRIPTIONS[platform]}.
              </strong>{" "}
              {ADMIN_RANGE_LABELS[range]} ({PERIOD_DESCRIPTIONS[range]}). Giờ theo {ADMIN_TIME_ZONE} (UTC+7).
              {available && dashboard.ok ? <> Dữ liệu lúc {formatAsOf(dashboard.data.generatedAt)}.</> : null}
            </p>
          </div>
          <div className="admin-header__actions">
            <RangeFilter range={range} platform={platform} />
            <RefreshButton />
          </div>
        </div>
      </header>

      {available ? (
        <OverallSections dashboard={dashboard} live={live} />
      ) : (
        <Section id="platform-unavailable" title={`Số liệu ${ADMIN_PLATFORM_LABELS[platform]}`}>
          <PlatformUnavailable platform={platform} range={range} />
        </Section>
      )}
    </AdminFrame>
  );
}

/**
 * Toàn bộ (Overall): every record, counted once. Key metrics; user growth and match activity side by side; the mode
 * distribution and the live activity side by side; a short match summary; the closed "not tracked" panel. Each figure
 * appears once. The section ids stay those the sidebar links to (#users, #games, #live, #not-tracked).
 */
function OverallSections({ dashboard, live }: { dashboard: AdminResult<DashboardData>; live: AdminResult<AdminLive> }) {
  return (
    <>
      <Section id="summary" title="Chỉ số chính">
        <KeyFigures dashboard={dashboard} live={live} />
        <p className="admin-muted" data-testid="admin-overall-note">
          Số liệu Toàn bộ đếm mỗi tài khoản và mỗi trận Online đúng một lần, dù người chơi dùng ứng dụng nào. Dữ liệu
          chưa ghi nhận nền tảng, nên chưa thể tách riêng Web và Android.
        </p>
      </Section>

      <div className="admin-pair">
        <Section id="users" title="Tăng trưởng người dùng">
          <Loaded result={dashboard}>{(data) => <UserGrowth data={data} />}</Loaded>
          <p>
            <Link href={ADMIN_USERS_PATH} prefetch={false} className="admin-text-link" data-testid="admin-open-directory">
              Mở danh bạ người dùng (tìm theo email) →
            </Link>
          </p>
        </Section>
        <Section id="activity" title="Hoạt động trận đấu">
          <Loaded result={dashboard}>{(data) => <MatchActivity data={data} />}</Loaded>
        </Section>
      </div>

      <div className="admin-pair">
        <Section id="games" title="Phân bố chế độ chơi">
          <Loaded result={dashboard}>{(data) => <ModeDistribution data={data} />}</Loaded>
        </Section>
        <Section id="live" title="Hoạt động trực tuyến">
          <Loaded result={live}>{(data) => <OnlineActivity data={data} dashboard={dashboard} />}</Loaded>
        </Section>
      </div>

      <Section id="details" title="Chi tiết trận đấu">
        <Loaded result={dashboard}>{(data) => <MatchDetails data={data} />}</Loaded>
      </Section>

      <section id="not-tracked" aria-label="Chưa được theo dõi" className="admin-section admin-section--quiet">
        <details>
          <summary className="admin-section__title admin-section__summary">Chưa được theo dõi</summary>
          <NotTracked />
        </details>
      </section>
    </>
  );
}

function PlatformSwitch({ range, platform }: { range: AdminRange; platform: AdminPlatform }) {
  return (
    <nav aria-label="Nền tảng" className="admin-platform">
      {ADMIN_PLATFORMS.map((p) => (
        <Link
          key={p}
          href={adminPath(range, p)}
          prefetch={false}
          scroll={false}
          aria-current={p === platform ? "page" : undefined}
          className="admin-platform__option"
        >
          <span className="admin-platform__label">{ADMIN_PLATFORM_LABELS[p]}</span>
          <span className="admin-platform__hint">{ADMIN_PLATFORM_DESCRIPTIONS[p]}</span>
        </Link>
      ))}
    </nav>
  );
}

const NOT_LOADED = "Không có dữ liệu: chưa tải được.";

/**
 * The four key metrics. Each card reads its own answer: if that answer failed, the card says the figure is not
 * available instead of showing 0 (the sections below show the error itself).
 */
function KeyFigures({ dashboard, live }: { dashboard: AdminResult<DashboardData>; live: AdminResult<AdminLive> }) {
  const d = dashboard.ok ? dashboard.data : null;
  const l = live.ok ? live.data : null;
  return (
    <dl className="admin-kpis admin-kpis--headline">
      <Kpi
        label="Tổng người dùng"
        value={d ? formatCount(d.users.registeredTotal) : "—"}
        note={d ? "Toàn thời gian. Tài khoản được tạo khi đăng nhập Online lần đầu." : NOT_LOADED}
        testId="summary-registered"
      />
      <Kpi
        label="Người dùng mới"
        value={d ? formatCount(d.users.newInPeriod) : "—"}
        note={d ? `Đăng ký ${PERIOD_DESCRIPTIONS[d.range]}.` : NOT_LOADED}
        testId="summary-new-users"
      />
      <Kpi
        label="Trận đã hoàn thành"
        value={d ? formatCount(d.matches.completed) : "—"}
        note={d ? `Trận Online tạo ${PERIOD_DESCRIPTIONS[d.range]} và đã kết thúc có kết quả.` : NOT_LOADED}
        testId="summary-completed"
      />
      <Kpi
        label="Trận đang diễn ra"
        value={l ? formatCount(l.matches.ready + l.matches.inProgress) : "—"}
        note={l ? "Đang chuẩn bị hoặc đang chơi, ngay lúc này." : NOT_LOADED}
        testId="summary-live-matches"
      />
    </dl>
  );
}

/**
 * Web or Android: no record carries a platform, so nothing can be counted for one platform alone. No figure is shown,
 * none is estimated, and Toàn bộ stays complete.
 */
function PlatformUnavailable({ platform, range }: { platform: AdminPlatform; range: AdminRange }) {
  const name = ADMIN_PLATFORM_LABELS[platform];
  const metrics = [
    ["Tổng người dùng và người dùng mới", "Tài khoản chỉ ghi thời điểm tạo, không ghi ứng dụng đã dùng để tạo."],
    ["Người chơi tham gia trận Online", "Mỗi chỗ ngồi trong trận chỉ ghi người chơi, không ghi ứng dụng người đó dùng."],
    [
      "Trận Online, kết quả và chế độ chơi",
      "Mỗi trận ghi chế độ (Ghép trận nhanh hoặc Phòng riêng), không ghi ứng dụng của người chơi.",
    ],
    ["Phòng, trận và lượt tìm trận đang diễn ra", "Phòng, trận và lượt tìm trận cũng không ghi ứng dụng."],
  ] as const;
  return (
    <div className="admin-unavailable" role="status" data-testid="admin-platform-unavailable">
      <p className="admin-unavailable__lead">
        Chưa có số liệu riêng cho {name}. Web và ứng dụng Android dùng chung hệ thống đăng nhập và chung các chức năng trò
        chơi, và chưa bản ghi nào lưu nền tảng tạo ra nó. Nếu hiển thị một con số ở đây thì đó chỉ là phỏng đoán, nên không
        có số nào được hiển thị.
      </p>
      <ul className="admin-not-tracked">
        {metrics.map(([metric, reason]) => (
          <li key={metric}>
            <strong>{metric}</strong>
            <span>{reason}</span>
          </li>
        ))}
      </ul>
      <p className="admin-muted">
        Cần có: backend ghi lại nền tảng khi tạo tài khoản, chỗ ngồi trong trận, phòng và lượt tìm Ghép trận nhanh, và ứng
        dụng Android gửi thông tin đó. Các bản ghi cũ sẽ giữ trạng thái &quot;chưa rõ nền tảng&quot; và chỉ được tính trong
        Toàn bộ. Đây là thay đổi backend, không thuộc phạm vi bảng điều khiển này.
      </p>
      <p>
        <Link href={adminPath(range)} prefetch={false} className="admin-text-link" data-testid="admin-show-overall">
          Xem số liệu Toàn bộ →
        </Link>
      </p>
    </div>
  );
}

function RangeFilter({ range, platform }: { range: AdminRange; platform: AdminPlatform }) {
  return (
    <nav aria-label="Khoảng thời gian" className="admin-range">
      {ADMIN_RANGES.map((r) => (
        <Link
          key={r}
          href={adminPath(r, platform)}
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
      Không tải được số liệu này. Hãy bấm Làm mới; nếu vẫn lỗi, hãy xem server log với từ khoá &quot;[admin-rpc]&quot;.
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

/** A compact figure inside a panel: label left, value right, optional note below. */
function Stat({ label, value, note, testId }: { label: string; value: string; note?: string; testId?: string }) {
  return (
    <div className="admin-stat" data-testid={testId}>
      <dt className="admin-stat__label">{label}</dt>
      <dd className="admin-stat__value">{value}</dd>
      {note ? <dd className="admin-stat__note">{note}</dd> : null}
    </div>
  );
}

/** New registered users per bucket of the selected period (database series `newUsers`). */
function UserGrowth({ data }: { data: DashboardData }) {
  return (
    <ColumnChart
      title={`Người dùng mới ${unitLabel(data.unit)}`}
      series={[{ name: "Người dùng mới", tone: 1 }]}
      points={data.series.map((p) => ({ label: bucketLabel(p.bucket, data.unit), values: [p.newUsers] }))}
      emptyText="Không có người dùng mới đăng ký trong khoảng thời gian này."
    />
  );
}

/** Bucket word for the Match activity title: the database groups a match by the time it was created. */
const CREATED_BUCKET: Record<DashboardData["unit"], string> = { hour: "giờ", day: "ngày", week: "tuần", month: "tháng" };

/**
 * Completed Online matches per bucket (database series `matchesCompleted`). The database groups a match by the time it
 * was created and counts it by its status now, so a match is in the bucket where it started, not where it ended.
 */
function MatchActivity({ data }: { data: DashboardData }) {
  return (
    <>
      <ColumnChart
        title={`Trận hoàn thành theo ${CREATED_BUCKET[data.unit]} tạo trận`}
        series={[{ name: "Trận hoàn thành", tone: 1 }]}
        points={data.series.map((p) => ({ label: bucketLabel(p.bucket, data.unit), values: [p.matchesCompleted] }))}
        emptyText="Không có trận nào tạo trong khoảng thời gian này đã kết thúc có kết quả."
      />
      <p className="admin-muted">
        Số trận được nhóm theo thời điểm tạo trận, không phải thời điểm hoàn thành. Chế độ chơi với máy không được ghi
        nhận.
      </p>
    </>
  );
}

/** Online matches created in the period, by mode (database `bySource`): counts and shares in the legend. */
function ModeDistribution({ data }: { data: DashboardData }) {
  return (
    <DonutChart
      title={`Trận Online tạo ${PERIOD_DESCRIPTIONS[data.range]}, theo chế độ chơi`}
      slices={[
        { name: "Ghép trận nhanh (Quick Match) – Xếp hạng", value: data.matches.bySource.quick_match.total, tone: 1 },
        { name: "Phòng riêng (Private Room) – Giải trí", value: data.matches.bySource.private_room.total, tone: 2 },
      ]}
      centerLabel="trận"
      emptyText="Không có trận Online nào được tạo trong khoảng thời gian này."
    />
  );
}

/**
 * Live figures from the game records (not presence), and the different players of the period. The number of live
 * matches is a key metric, so it is not repeated here.
 */
function OnlineActivity({ data, dashboard }: { data: AdminLive; dashboard: AdminResult<DashboardData> }) {
  const rooms = data.rooms.waiting + data.rooms.full;
  const searches = data.quickMatch.searching + data.quickMatch.paired;
  return (
    <>
      <p className="admin-muted">
        Ngay lúc này, theo dữ liệu trận đấu lúc {formatAsOf(data.generatedAt)}, không theo trạng thái kết nối: người chỉ
        mở trang web không được tính.
      </p>
      <dl className="admin-stats">
        <Stat
          label="Người chơi trong phòng, trận hoặc hàng chờ"
          value={formatCount(data.playersInPlay)}
          note="Số người chơi khác nhau, ngay lúc này."
          testId="kpi-players-in-play"
        />
        <Stat
          label="Phòng riêng đang mở"
          value={formatCount(rooms)}
          note={`${formatCount(data.rooms.waiting)} đang chờ · ${formatCount(data.rooms.full)} đã đủ hai người`}
          testId="kpi-open-rooms"
        />
        <Stat
          label="Lượt tìm Ghép trận nhanh"
          value={formatCount(searches)}
          note={`${formatCount(data.quickMatch.searching)} đang tìm · ${formatCount(data.quickMatch.paired)} đã ghép cặp`}
          testId="kpi-queue"
        />
        <Stat
          label="Người chơi tham gia trận Online trong kỳ"
          value={dashboard.ok ? formatCount(dashboard.data.users.matchParticipantsInPeriod) : "—"}
          note={
            dashboard.ok
              ? `Số người chơi khác nhau đã chơi trận Online tạo ${PERIOD_DESCRIPTIONS[dashboard.data.range]}.`
              : NOT_LOADED
          }
          testId="kpi-participants"
        />
      </dl>
      {data.rooms.overdue > 0 || data.matches.untimed > 0 ? (
        <p className="admin-note" data-testid="admin-live-cleanup">
          Đang chờ dọn dẹp, không tính ở trên:{" "}
          {[
            data.rooms.overdue > 0
              ? `${formatCount(data.rooms.overdue)} phòng đã quá hạn, sẽ được đóng ở lần quét kế tiếp (mỗi phút)`
              : null,
            data.matches.untimed > 0 ? `${formatCount(data.matches.untimed)} trận cũ từ trước khi có đồng hồ trận đấu` : null,
          ]
            .filter(Boolean)
            .join("; ")}
          .
        </p>
      ) : null}
    </>
  );
}

/**
 * Only what explains how the period's matches went: how many were created, how many were cancelled, the completion rate,
 * and how completed matches ended. Completed matches are a key metric and are not repeated.
 */
function MatchDetails({ data }: { data: DashboardData }) {
  const m = data.matches;
  return (
    <div className="admin-pair admin-pair--plain">
      <dl className="admin-stats" data-testid="admin-match-status">
        <Stat label="Trận đã tạo" value={formatCount(m.total)} note="Trận Online tạo trong khoảng thời gian này." testId="kpi-matches" />
        <Stat label="Trận bị huỷ" value={formatCount(m.cancelled)} note="Kết thúc không có kết quả." testId="kpi-cancelled" />
        <Stat
          label="Tỉ lệ hoàn thành"
          value={formatRate(m.completionRate)}
          note="Hoàn thành ÷ (hoàn thành + bị huỷ). Trận chưa kết thúc không được tính."
          testId="kpi-completion-rate"
        />
      </dl>
      <dl className="admin-stats" data-testid="admin-end-reasons">
        <Stat label="Đấu đến hết trận" value={formatCount(m.endReasons.normal)} note="Trận đã hoàn thành." />
        <Stat label="Thắng do đối thủ rời trận" value={formatCount(m.endReasons.forfeit)} note="Trận đã hoàn thành." />
        <Stat label="Thắng do đối thủ hết giờ chọn nước" value={formatCount(m.endReasons.timeout)} note="Trận đã hoàn thành." />
      </dl>
    </div>
  );
}

function NotTracked() {
  const rows = [
    [
      "Lượt truy cập website, khách truy cập, nguồn truy cập, thời điểm truy cập",
      "Chưa có cơ chế theo dõi lượt truy cập; Chính sách quyền riêng tư nêu rõ không dùng công cụ phân tích. PO đã hoãn.",
    ],
    ["Trận chơi với máy", "Chế độ chơi với máy chạy hoàn toàn trên trình duyệt và không ghi nhận gì. PO đã hoãn."],
    ["Số lượt đăng nhập theo thời gian", "Chưa ghi nhận sự kiện đăng nhập, chỉ ghi lần đăng nhập đầu tiên (đăng ký)."],
    [
      "Trạng thái trực tuyến (người đang mở trang)",
      "Trạng thái trực tuyến chỉ có trong thời gian thực và không được lưu; các số liệu trực tuyến ở trên dùng dữ liệu trận đấu.",
    ],
    [
      "Nền tảng (Web, Android) và vị trí địa lý",
      "Chưa bản ghi nào lưu nền tảng, nên chưa thể tách Web và Android (xem chế độ Web và Android); không thu thập vị trí.",
    ],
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
