import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/auth";
import { AuditClient } from "@/components/audit/audit-client";

export const metadata: Metadata = { title: "Audit Log" };

export default async function AuditPage() {
  const user = await requirePageUser();
  if (user.role !== "OWNER") redirect("/dashboard?denied=owner");
  return <AuditClient />;
}
