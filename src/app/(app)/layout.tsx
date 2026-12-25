import { requirePageUser } from "@/lib/auth";
import { getSettings } from "@/services/settings.service";
import { AppShell } from "@/components/app-shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();
  const settings = await getSettings();
  const todayLabel = new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date());

  return (
    <AppShell
      user={user}
      companyName={settings.companyName}
      companyState={settings.state}
      todayLabel={todayLabel}
    >
      {children}
    </AppShell>
  );
}
