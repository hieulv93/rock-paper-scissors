import Link from "next/link";
import type { ReactNode } from "react";
import { ADMIN_HOME_PATH, ONLINE_HOME_PATH } from "@/features/online/redirect";
import { ADMIN_USERS_PATH } from "../admin-users";

export type AdminPage = "dashboard" | "users";

/**
 * The Admin frame: sidebar and main area. Access to protected data is decided by the Admin database functions, not by
 * this frame: a page renders it only after its Admin call has answered, and a refusal (ADMIN_REQUIRED) or a missing
 * function gives "page not found" instead. On a server error the frame can still render, with the visitor's own e-mail
 * and a generic error message in place of the data; no dashboard figure or user-directory row is rendered unless the
 * Admin call succeeded. On the dashboard the section links are in-page anchors (the chosen period stays); from other
 * Admin pages they lead back to the dashboard sections. When the page shows none of those sections (the Web and
 * Android perspectives, which have no figures), `sectionLinks={false}` leaves them out, so no link points at a section
 * that is not there; Overview and the user directory stay.
 */
export function AdminFrame({
  current,
  email,
  testId,
  sectionLinks = true,
  children,
}: {
  current: AdminPage;
  email: string | null;
  testId: string;
  sectionLinks?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="admin-layout" data-testid={testId}>
      <AdminSidebar current={current} email={email} sectionLinks={sectionLinks} />
      <main className="admin-main">{children}</main>
    </div>
  );
}

function AdminSidebar({ current, email, sectionLinks }: { current: AdminPage; email: string | null; sectionLinks: boolean }) {
  const section = (id: string) => (current === "dashboard" ? `#${id}` : `${ADMIN_HOME_PATH}#${id}`);
  return (
    <aside className="admin-sidebar">
      <p className="admin-sidebar__brand">
        RPS ARENA <span>Admin</span>
      </p>
      <nav aria-label="Quản trị" className="admin-sidebar__nav">
        <a href={current === "dashboard" ? "#overview" : ADMIN_HOME_PATH}>Tổng quan</a>
        {sectionLinks ? <a href={section("users")}>Người dùng</a> : null}
        <Link
          href={ADMIN_USERS_PATH}
          prefetch={false}
          aria-current={current === "users" ? "page" : undefined}
          className={sectionLinks ? "admin-sidebar__sub" : undefined}
        >
          Danh bạ người dùng
        </Link>
        {sectionLinks ? (
          <>
            <a href={section("games")}>Trận đấu</a>
            <a href={section("live")}>Hoạt động trực tuyến</a>
            <a href={section("not-tracked")}>Chưa được theo dõi</a>
          </>
        ) : null}
      </nav>
      <div className="admin-sidebar__footer">
        <Link href={ONLINE_HOME_PATH} prefetch={false}>
          Quay lại trò chơi
        </Link>
        <p className="admin-sidebar__account" data-testid="admin-account">
          <span className="admin-sidebar__account-label">Đang đăng nhập bằng</span>
          {email ? (
            <span className="admin-sidebar__email" title={email} data-testid="admin-email">
              {email}
            </span>
          ) : (
            <span className="admin-sidebar__email admin-sidebar__email--missing" data-testid="admin-email-missing">
              Không có email
            </span>
          )}
        </p>
        <form method="post" action="/auth/sign-out">
          <button type="submit" className="admin-link-button">
            Đăng xuất
          </button>
        </form>
      </div>
    </aside>
  );
}
