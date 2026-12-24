import type { Metadata } from "next";
import "@/features/admin/components/admin.css";

export const metadata: Metadata = {
  title: "RPS ARENA Admin",
  robots: { index: false, follow: false },
};

/**
 * Admin area. Deliberately empty of anything Admin-specific: the sidebar and every figure are rendered by the page only
 * after the database has confirmed Admin, so other visitors get "page not found" and nothing else.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <div className="admin-root">{children}</div>;
}
