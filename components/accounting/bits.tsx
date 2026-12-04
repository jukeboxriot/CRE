import Link from "next/link";
import type { ReactNode } from "react";
import { fmtCents } from "@/lib/accounting/money";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui";

/** Right-aligned money cell; credits/negatives in parentheses. */
export function M({ c, strong, noCents = true, className, tone }: { c: number; strong?: boolean; noCents?: boolean; className?: string; tone?: "variance" }) {
  const color = tone === "variance" ? (c < 0 ? "text-red-600" : c > 0 ? "text-green-700" : "") : c < 0 ? "text-red-600" : "";
  return <span className={cn("tabular-nums", strong && "font-semibold", color, className)}>{fmtCents(c, { parens: true, noCents })}</span>;
}

export const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-gray-500";
export const thr = "px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-gray-500";
export const td = "px-3 py-2";
export const tdr = "px-3 py-2 text-right tabular-nums";

export function Table({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full text-sm", className)} data-testid={testId}>
        {children}
      </table>
    </div>
  );
}

export function CsvLink({ report, params }: { report: string; params: Record<string, string | undefined> }) {
  const q = new URLSearchParams({ report });
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  return (
    <a href={`/api/accounting/export?${q.toString()}`} className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 print:hidden" data-testid={`csv-${report}`}>
      Export CSV
    </a>
  );
}

const reconTone = { DRAFT: "amber", FINALIZED: "blue", BILLED: "green" } as const;
export function ReconBadge({ status }: { status: "DRAFT" | "FINALIZED" | "BILLED" }) {
  return <Badge tone={reconTone[status]}>{status === "DRAFT" ? "Draft" : status === "FINALIZED" ? "Finalized" : "Billed"}</Badge>;
}

export function RentStatusBadge({ status }: { status: "occupied" | "expiring" | "vacant" }) {
  return <Badge tone={status === "occupied" ? "green" : status === "expiring" ? "amber" : "red"}>{status === "occupied" ? "Occupied" : status === "expiring" ? "Expiring" : "Vacant"}</Badge>;
}

/** GET filter bar. Fields: property select + any of from / to / asOf / by / year. */
export function FilterBar({
  properties,
  values,
  fields,
  hidden,
  years,
}: {
  properties: { id: string; name: string }[];
  values: Record<string, string | undefined>;
  fields: ("property" | "from" | "to" | "asOf" | "by" | "year")[];
  hidden?: Record<string, string>;
  years?: number[];
}) {
  const input = "rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm";
  return (
    <form method="get" className="mb-4 flex flex-wrap items-end gap-3 print:hidden" data-testid="filters">
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {fields.includes("property") && (
        <label className="text-xs font-medium text-gray-600">
          Property
          <select name="propertyId" defaultValue={values.propertyId ?? ""} className={cn(input, "mt-1 block min-w-48")}>
            <option value="">All properties</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {fields.includes("year") && (
        <label className="text-xs font-medium text-gray-600">
          Year
          <select name="year" defaultValue={values.year ?? ""} className={cn(input, "mt-1 block")}>
            <option value="">All years</option>
            {(years ?? []).map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      )}
      {fields.includes("from") && (
        <label className="text-xs font-medium text-gray-600">
          From
          <input type="date" name="from" defaultValue={values.from} className={cn(input, "mt-1 block")} />
        </label>
      )}
      {fields.includes("to") && (
        <label className="text-xs font-medium text-gray-600">
          To
          <input type="date" name="to" defaultValue={values.to} className={cn(input, "mt-1 block")} />
        </label>
      )}
      {fields.includes("asOf") && (
        <label className="text-xs font-medium text-gray-600">
          As of
          <input type="date" name="asOf" defaultValue={values.asOf} className={cn(input, "mt-1 block")} />
        </label>
      )}
      {fields.includes("by") && (
        <label className="text-xs font-medium text-gray-600">
          Columns
          <select name="by" defaultValue={values.by ?? "month"} className={cn(input, "mt-1 block")}>
            <option value="month">By month</option>
            <option value="year">By year</option>
          </select>
        </label>
      )}
      <button type="submit" className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-800">
        Apply
      </button>
    </form>
  );
}

export function SectionLink({ href, title, children, testId }: { href: string; title: string; children: ReactNode; testId?: string }) {
  return (
    <Link href={href} className="block rounded-lg bg-white p-5 shadow hover:ring-2 hover:ring-gray-300" data-testid={testId}>
      <div className="text-base font-semibold text-gray-900">{title} →</div>
      <div className="mt-1 text-sm text-gray-600">{children}</div>
    </Link>
  );
}
