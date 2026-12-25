import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold leading-5",
  {
    variants: {
      variant: {
        default: "bg-slate-900/90 text-white",
        navy: "bg-primary/10 text-primary",
        accent: "bg-amber-100 text-amber-800",
        success: "bg-emerald-100 text-emerald-800",
        warning: "bg-amber-100 text-amber-800",
        destructive: "bg-rose-100 text-rose-700",
        muted: "bg-slate-100 text-slate-600",
        info: "bg-sky-100 text-sky-800",
        outline: "border border-slate-200 bg-white text-slate-600",
      },
    },
    defaultVariants: { variant: "muted" },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { badgeVariants };
