import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/auth";
import { SettingsClient } from "@/components/settings/settings-client";

export const metadata: Metadata = { title: "Company Settings" };

export default async function SettingsPage() {
  const user = await requirePageUser();
  if (user.role !== "OWNER") redirect("/dashboard?denied=owner");
  return <SettingsClient />;
}
