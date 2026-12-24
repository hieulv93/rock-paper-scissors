import { Suspense } from "react";
import { AdminLoading } from "@/features/admin/components/admin-loading";
import { AdminUserDirectory } from "@/features/admin/components/user-directory";

export default function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <AdminUserDirectory searchParams={searchParams} />
    </Suspense>
  );
}
