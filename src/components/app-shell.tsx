"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Boxes,
  FileText,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  PackageSearch,
  Receipt,
  ScrollText,
  Settings,
  ShoppingCart,
  Truck,
  UserCog,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import { hasPermission, type PermissionKey } from "@/lib/permissions";
import { cn, initials } from "@/lib/utils";
import { apiRequest } from "@/lib/client";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  visible: (user: SessionUser) => boolean;
};

type NavSection = {
  label: string;
  items: NavItem[];
};

const anyPermission = (user: SessionUser, keys: PermissionKey[]) =>
  keys.some((key) => hasPermission(user, key));

const isOwner = (user: SessionUser) => user.role === "OWNER";

const NAV_SECTIONS: NavSection[] = [
  {
    label: "Overview",
    items: [
      {
        href: "/dashboard",
        label: "Dashboard",
        icon: LayoutDashboard,
        visible: () => true,
      },
      {
        href: "/billing",
        label: "Billing & Invoices",
        icon: FileText,
        visible: (user) =>
          anyPermission(user, ["canCreateInvoice", "canManageCustomers", "canRecordPayment", "canViewProfit"]),
      },
      {
        href: "/payments",
        label: "Payments",
        icon: Wallet,
        visible: (user) =>
          anyPermission(user, ["canRecordPayment", "canManageCustomers", "canViewProfit"]),
      },
      {
        href: "/expenses",
        label: "Expenses",
        icon: Receipt,
        visible: (user) => anyPermission(user, ["canManageExpenses", "canViewProfit"]),
      },
    ],
  },
  {
    label: "Operations",
    items: [
      {
        href: "/purchases",
        label: "Purchases",
        icon: ShoppingCart,
        visible: (user) => anyPermission(user, ["canManagePurchases", "canViewProfit"]),
      },
      {
        href: "/inventory",
        label: "Inventory",
        icon: Boxes,
        visible: (user) =>
          anyPermission(user, [
            "canViewMaterials",
            "canManageInventory",
            "canCreateInvoice",
            "canChangePrice",
            "canViewProfit",
          ]),
      },
    ],
  },
  {
    label: "Master Data",
    items: [
      {
        href: "/customers",
        label: "Customers",
        icon: Users,
        visible: (user) =>
          anyPermission(user, ["canManageCustomers", "canCreateInvoice", "canRecordPayment", "canViewProfit"]),
      },
      {
        href: "/suppliers",
        label: "Suppliers",
        icon: Truck,
        visible: (user) =>
          anyPermission(user, ["canManageSuppliers", "canManagePurchases", "canRecordPayment", "canViewProfit"]),
      },
      {
        href: "/materials",
        label: "Materials & Pricing",
        icon: PackageSearch,
        visible: (user) =>
          anyPermission(user, ["canViewMaterials", "canChangePrice", "canCreateInvoice", "canViewProfit"]),
      },
    ],
  },
  {
    label: "Insights & Admin",
    items: [
      {
        href: "/reports",
        label: "Financial Reports",
        icon: BarChart3,
        visible: (user) => hasPermission(user, "canViewProfit"),
      },
      {
        href: "/employees",
        label: "Employees",
        icon: UserCog,
        visible: (user) => hasPermission(user, "canManageEmployees"),
      },
      {
        href: "/settings",
        label: "Company Settings",
        icon: Settings,
        visible: isOwner,
      },
      {
        href: "/audit",
        label: "Audit Log",
        icon: ScrollText,
        visible: isOwner,
      },
    ],
  },
];

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function findActiveLabel(pathname: string): string {
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      if (isActivePath(pathname, item.href)) return item.label;
    }
  }
  return "Dashboard";
}

export function AppShell({
  user,
  companyName,
  todayLabel,
  children,
}: {
  user: SessionUser;
  companyName: string;
  companyState?: string | null;
  todayLabel: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const sections = useMemo(
    () =>
      NAV_SECTIONS.map((section) => ({
        label: section.label,
        items: section.items.filter((item) => item.visible(user)),
      })).filter((section) => section.items.length > 0),
    [user],
  );

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
    } catch {
      // Clearing cookies client-side is handled by the response; navigate regardless.
    }
    router.replace("/login");
    router.refresh();
  }

  const activeLabel = findActiveLabel(pathname);
  const brandName = companyName || "SRI AMMAN TRADERS";

  const sidebar = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 items-center gap-3 border-b border-white/10 px-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-400 text-[11px] font-extrabold tracking-tight text-slate-950 shadow-sm">
          SAT
        </div>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-extrabold uppercase tracking-[0.14em] text-white">{brandName}</p>
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-sidebar-muted">ERP Console</p>
        </div>
      </div>

      <nav className="scrollbar-thin flex-1 space-y-6 overflow-y-auto px-3 py-4">
        {sections.map((section) => (
          <div key={section.label}>
            <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.22em] text-sidebar-muted/80">
              {section.label}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isActivePath(pathname, item.href);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors",
                        active
                          ? "bg-sidebar-accent text-white shadow-inner ring-1 ring-white/10"
                          : "text-sidebar-muted hover:bg-white/5 hover:text-white",
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-[17px] w-[17px] shrink-0 transition-colors",
                          active ? "text-amber-300" : "text-sidebar-muted group-hover:text-amber-200",
                        )}
                      />
                      <span className="truncate">{item.label}</span>
                      {active ? <span className="ml-auto h-1.5 w-1.5 rounded-full bg-amber-400" /> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5 ring-1 ring-white/10">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-400 text-xs font-extrabold text-slate-950">
            {initials(user.name) || "U"}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-bold text-white">{user.name}</p>
            <p className="truncate text-[11px] font-medium text-sidebar-muted">
              {user.role === "OWNER" ? "Owner · Full access" : "Employee"}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-lg p-2 text-sidebar-muted transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:opacity-60"
          >
            {loggingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] lg:block">{sidebar}</aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-[276px] max-w-[85vw] shadow-elevated">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 z-10 rounded-md p-1.5 text-sidebar-muted hover:bg-white/10 hover:text-white"
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebar}
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/85 px-4 backdrop-blur sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-100 lg:hidden"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-800">{activeLabel}</p>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-xs font-medium text-slate-500 sm:inline">{todayLabel}</span>
            <span
              className={cn(
                "rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider",
                user.role === "OWNER" ? "bg-primary text-white" : "bg-slate-100 text-slate-600",
              )}
            >
              {user.role === "OWNER" ? "Owner" : "Employee"}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
