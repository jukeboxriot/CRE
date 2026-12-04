import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Card({ children, className, "data-testid": testId }: { children: ReactNode; className?: string; "data-testid"?: string }) {
  return <div className={cn("rounded-lg bg-white p-6 shadow", className)} data-testid={testId}>{children}</div>;
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <Card className="p-5">
      <div className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</div>
      <div className="mt-1 text-2xl font-bold text-gray-900">{value}</div>
      {sub && <div className="mt-1 text-sm text-gray-500">{sub}</div>}
    </Card>
  );
}

const tones = {
  green: "bg-green-100 text-green-800",
  amber: "bg-amber-100 text-amber-800",
  red: "bg-red-100 text-red-800",
  gray: "bg-gray-100 text-gray-700",
  blue: "bg-blue-100 text-blue-800",
} as const;

export function Badge({ tone = "gray", children }: { tone?: keyof typeof tones; children: ReactNode }) {
  return <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-medium", tones[tone])}>{children}</span>;
}

export function OccupancyBar({ ratio }: { ratio: number }) {
  const w = Math.max(0, Math.min(1, ratio)) * 100;
  const color = ratio >= 0.9 ? "bg-green-500" : ratio >= 0.7 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="h-1.5 w-24 overflow-hidden rounded-full bg-gray-200">
      <div className={cn("h-full", color)} style={{ width: `${w}%` }} />
    </div>
  );
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-3xl font-bold">{title}</h1>
        {sub && <div className="mt-1 text-gray-600">{sub}</div>}
      </div>
      {actions && <div className="flex items-center gap-3">{actions}</div>}
    </div>
  );
}

export const btnPrimary = "rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800";
export const btnSecondary = "rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50";
export const linkCls = "text-blue-700 hover:underline";
