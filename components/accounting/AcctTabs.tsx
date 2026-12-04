"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const tabs = [
  { href: "/accounting", label: "Overview", exact: true },
  { href: "/accounting/budgets", label: "Budgets" },
  { href: "/accounting/rent-rolls", label: "Rent Rolls" },
  { href: "/accounting/reporting", label: "Reporting" },
  { href: "/accounting/cam-reconciliation", label: "CAM Reconciliation" },
  { href: "/accounting/receivables", label: "Receivables" },
  { href: "/accounting/expenses", label: "Expenses" },
];

export function AcctTabs() {
  const path = usePathname();
  return (
    <nav className="mb-6 flex flex-wrap gap-1 border-b border-gray-200 print:hidden" data-testid="acct-tabs">
      {tabs.map((t) => {
        const active = t.exact ? path === t.href : path === t.href || path.startsWith(t.href + "/");
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", active ? "border-gray-900 text-gray-900" : "border-transparent text-gray-500 hover:text-gray-800")}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
