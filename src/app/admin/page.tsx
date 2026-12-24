import { Suspense } from "react";
import { AdminDashboard } from "@/features/admin/components/admin-dashboard";
import { AdminLoading } from "@/features/admin/components/admin-loading";

export default function AdminPage({ searchParams }: PageProps<"/admin">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <AdminDashboard searchParams={searchParams} />
    </Suspense>
  );
}
