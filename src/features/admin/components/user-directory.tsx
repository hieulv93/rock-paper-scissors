import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdminUsers, type AdminUserPage } from "../admin-api";
import { ADMIN_TIME_ZONE } from "../admin-range";
import { getAdminSession } from "../admin-session";
import { ADMIN_USERS_PATH, normalizeUserSearch, parseUserPage, usersPath } from "../admin-users";
import { formatAsOf, formatCount } from "../format";
import { AdminFrame } from "./admin-frame";
import { UserSearch } from "./user-search";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Admin user directory (F-03), read only: RPS User ID, e-mail and registration time, newest first, 25 per page, with a
 * search by e-mail. Authorization is the database's: rps_admin_list_users checks rps_admins before reading any user,
 * so a non-Admin (or a missing migration) gets "page not found" here and no e-mail ever leaves the database for them.
 * The sign-in return path is /admin/users without the search, so a search text never travels through the sign-in.
 */
export async function AdminUserDirectory({ searchParams }: Props) {
  const params = await searchParams;
  const search = normalizeUserSearch(typeof params.q === "string" ? params.q : "");
  const page = parseUserPage(typeof params.page === "string" ? params.page : undefined);

  const { supabase, email } = await getAdminSession(ADMIN_USERS_PATH);
  const result = await getAdminUsers(supabase, { search, page });
  if (!result.ok && (result.code === "FORBIDDEN" || result.code === "NOT_INSTALLED")) {
    if (result.code === "NOT_INSTALLED") {
      console.warn("[admin] the user directory function is not installed (migration 20261229000000 not applied)");
    }
    notFound();
  }

  return (
    <AdminFrame current="users" email={email} testId="admin-user-directory">
      <header className="admin-header">
        <div>
          <h1 className="admin-title">Danh bạ người dùng</h1>
          <p className="admin-muted">
            Chỉ xem. Tài khoản được tạo khi đăng nhập Online lần đầu; giờ theo {ADMIN_TIME_ZONE} (UTC+7). Email hiển thị là
            email của phương thức đăng nhập đầu tiên có email; ô tìm kiếm tìm cả email của các phương thức đăng nhập khác
            đã liên kết.
          </p>
        </div>
      </header>
      <section aria-labelledby="directory-heading" className="admin-section">
        <h2 id="directory-heading" className="admin-section__title">
          Người dùng
        </h2>
        <UserSearch initial={search} />
        {result.ok ? (
          <UserTable data={result.data} page={page} search={search} />
        ) : (
          <p role="alert" className="admin-error" data-testid="admin-section-error">
            Không tải được danh sách người dùng. Hãy thử lại; nếu vẫn lỗi, hãy xem server log với từ khoá &quot;[admin-rpc]&quot;.
          </p>
        )}
      </section>
    </AdminFrame>
  );
}

function UserTable({ data, page, search }: { data: AdminUserPage; page: number; search: string }) {
  if (data.total === 0) {
    return (
      <p className="admin-empty" data-testid="admin-users-empty">
        {search ? <>Không có email người dùng nào chứa &ldquo;{search}&rdquo;.</> : "Chưa có người dùng nào đăng ký."}
      </p>
    );
  }

  const pages = Math.max(1, Math.ceil(data.total / data.limit));
  if (data.users.length === 0) {
    return (
      <p className="admin-empty" data-testid="admin-users-past-end">
        <span>
          Trang này nằm sau trang cuối (trang {formatCount(pages)}).{" "}
          <Link href={usersPath({ search })} prefetch={false} className="admin-text-link">
            Về trang đầu
          </Link>
        </span>
      </p>
    );
  }

  const first = data.offset + 1;
  const last = data.offset + data.users.length;
  return (
    <>
      <p className="admin-muted" data-testid="admin-users-summary">
        {formatCount(first)}–{formatCount(last)} trên {formatCount(data.total)} {search ? "người dùng phù hợp" : "người dùng"}
      </p>
      <div className="admin-table-scroll">
        <table className="admin-table admin-users" data-testid="admin-users">
          <caption className="admin-visually-hidden">Người dùng đã đăng ký, mới nhất trước</caption>
          <thead>
            <tr>
              <th scope="col">RPS User ID</th>
              <th scope="col">Email</th>
              <th scope="col">Thời điểm đăng ký</th>
            </tr>
          </thead>
          <tbody>
            {data.users.map((user) => (
              <tr key={user.rpsUserId}>
                <td className="admin-users__id">{user.rpsUserId}</td>
                <td className="admin-users__email">
                  {user.email ?? (
                    <span className="admin-muted" title="Các phương thức đăng nhập của tài khoản này không có email">
                      Không có email
                    </span>
                  )}
                </td>
                <td className="admin-users__date">{formatAsOf(user.registeredAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 ? (
        <nav aria-label="Phân trang" className="admin-pagination">
          {page > 1 ? (
            <Link href={usersPath({ search, page: page - 1 })} prefetch={false} scroll={false} className="admin-button">
              Trang trước
            </Link>
          ) : null}
          <span className="admin-muted">
            Trang {formatCount(page)} / {formatCount(pages)}
          </span>
          {page < pages ? (
            <Link href={usersPath({ search, page: page + 1 })} prefetch={false} scroll={false} className="admin-button">
              Trang sau
            </Link>
          ) : null}
        </nav>
      ) : null}
    </>
  );
}
