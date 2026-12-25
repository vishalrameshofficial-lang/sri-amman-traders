import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BarChart3, Boxes, FileText, ShieldCheck } from "lucide-react";
import { getSessionUser } from "@/lib/auth";
import { LoginForm } from "@/components/login-form";

export const metadata: Metadata = {
  title: "Sign in",
};

const highlights = [
  {
    icon: FileText,
    title: "GST-ready tax invoices",
    description: "Sequential invoice numbers, HSN codes, CGST/SGST/IGST split and A4 PDF output.",
  },
  {
    icon: Boxes,
    title: "Stock that stays honest",
    description: "Every purchase, sale, return and adjustment moves warehouse stock in one transaction.",
  },
  {
    icon: BarChart3,
    title: "Profit without guesswork",
    description: "Revenue, GST, collections and margins reported separately from live postings.",
  },
];

export default async function LoginPage() {
  const user = await getSessionUser();
  if (user) redirect("/dashboard");

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-sidebar text-white lg:flex lg:flex-col lg:justify-between">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.35]"
          style={{
            backgroundImage:
              "radial-gradient(60rem 30rem at -10% 0%, rgba(245,158,11,0.25), transparent 60%), radial-gradient(40rem 24rem at 110% 110%, rgba(56,189,248,0.16), transparent 60%), linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px)",
            backgroundSize: "auto, auto, 44px 44px, 44px 44px",
          }}
        />
        <div className="relative px-12 pt-12">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-400 text-sm font-extrabold tracking-tight text-slate-950 shadow-lg shadow-amber-500/20">
              SAT
            </div>
            <div>
              <p className="text-sm font-extrabold uppercase tracking-[0.22em] text-white">Sri Amman Traders</p>
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-sidebar-muted">
                Business ERP Console
              </p>
            </div>
          </div>

          <div className="mt-20 max-w-lg">
            <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-amber-300">Billing · Stock · Books</p>
            <h1 className="mt-4 text-4xl font-extrabold leading-[1.12] tracking-tight text-balance">
              Every kilogram, every invoice, accounted for.
            </h1>
            <p className="mt-4 text-[15px] leading-relaxed text-slate-300">
              One workspace for billing, material pricing, inventory, purchases, collections and financial
              reporting — built around how Sri Amman Traders actually trades.
            </p>
          </div>

          <ul className="mt-12 space-y-5">
            {highlights.map((item) => (
              <li key={item.title} className="flex gap-4">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-amber-300 ring-1 ring-white/10">
                  <item.icon className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">{item.title}</p>
                  <p className="mt-0.5 max-w-md text-[13px] leading-relaxed text-slate-400">{item.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative flex items-center gap-2 border-t border-white/10 px-12 py-5 text-[11px] font-medium uppercase tracking-[0.16em] text-sidebar-muted">
          <ShieldCheck className="h-3.5 w-3.5 text-amber-300" />
          Authorised personnel only · Every action is audited
        </div>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center bg-slate-50 px-5 py-12 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-sm font-extrabold tracking-tight text-amber-300">
              SAT
            </div>
            <div>
              <p className="text-sm font-extrabold uppercase tracking-[0.2em] text-slate-900">Sri Amman Traders</p>
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-500">ERP Console</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-card sm:p-8">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-amber-600">Secure sign in</p>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">Welcome back</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
              Sign in with the account created for you by the business owner.
            </p>
            <div className="mt-6">
              <LoginForm />
            </div>
          </div>

          <p className="mt-6 text-center text-xs leading-relaxed text-slate-500">
            Forgot your password? Ask the owner to reset it from the Employees page.
            <br />
            Never share your login credentials with anyone.
          </p>
        </div>
      </div>
    </div>
  );
}
