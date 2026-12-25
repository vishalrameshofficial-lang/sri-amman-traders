import type { Metadata } from "next";
import { allowedPermissionKeys, requirePagePermission } from "@/lib/auth";
import { EmployeesClient } from "@/components/employees/employees-client";

export const metadata: Metadata = { title: "Employees" };

export default async function EmployeesPage() {
  const user = await requirePagePermission("canManageEmployees");
  return (
    <EmployeesClient
      actorRole={user.role}
      currentUserId={user.id}
      allowedPermissionKeys={allowedPermissionKeys(user)}
    />
  );
}
