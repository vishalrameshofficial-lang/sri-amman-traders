"use client";

import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MonthlyPointDTO } from "@/types";
import { formatMoney } from "@/lib/format";

function axisMoney(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 10000000) return `₹${(value / 10000000).toFixed(1)}Cr`;
  if (abs >= 100000) return `₹${(value / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `₹${(value / 1000).toFixed(0)}k`;
  return `₹${value.toFixed(0)}`;
}

export function DashboardCharts({
  data,
  canViewProfit,
}: {
  data: MonthlyPointDTO[];
  canViewProfit: boolean;
}) {
  return (
    <div className="h-[320px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "#64748b", fontWeight: 600 }}
            dy={8}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={56}
            tick={{ fontSize: 11, fill: "#64748b" }}
            tickFormatter={(value) => axisMoney(Number(value))}
          />
          <Tooltip
            cursor={{ fill: "rgba(148,163,184,0.12)" }}
            contentStyle={{
              borderRadius: 12,
              border: "1px solid #e2e8f0",
              boxShadow: "0 12px 32px -12px rgb(15 23 42 / 0.18)",
              fontSize: 12,
              fontFamily: "inherit",
            }}
            formatter={(value, name) => [formatMoney(Number(value)), String(name)]}
          />
          <Legend
            iconType="circle"
            iconSize={8}
            wrapperStyle={{ fontSize: 12, paddingTop: 12, fontWeight: 600, color: "#475569" }}
          />
          <Bar dataKey="revenue" name="Revenue (excl. GST)" fill="#1e3a5f" radius={[4, 4, 0, 0]} maxBarSize={26} />
          <Bar dataKey="collections" name="Collections" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={26} />
          {canViewProfit ? (
            <>
              <Line
                type="monotone"
                dataKey="grossProfit"
                name="Gross profit"
                stroke="#059669"
                strokeWidth={2}
                dot={{ r: 3, strokeWidth: 1.5, fill: "#fff" }}
                activeDot={{ r: 5 }}
              />
              <Line
                type="monotone"
                dataKey="netProfit"
                name="Net profit"
                stroke="#e11d48"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={{ r: 3, strokeWidth: 1.5, fill: "#fff" }}
                activeDot={{ r: 5 }}
              />
            </>
          ) : null}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
