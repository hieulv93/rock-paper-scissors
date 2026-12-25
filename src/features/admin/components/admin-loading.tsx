/** The loading state names nothing: it is the same for every visitor until the database has answered. */
export function AdminLoading() {
  return (
    <div className="admin-loading" role="status" aria-label="Đang tải" data-testid="admin-loading">
      <span className="admin-skeleton admin-skeleton--title" />
      <span className="admin-skeleton" />
      <span className="admin-skeleton" />
      <span className="admin-skeleton" />
    </div>
  );
}
