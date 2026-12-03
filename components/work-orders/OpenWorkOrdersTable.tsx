import Link from "next/link";
import { fmtDate } from "@/lib/format";
import { isOverdue, type WoPriority, type WoStatus } from "@/lib/work-orders";
import { OverdueBadge, PriorityBadge, StatusBadge } from "./badges";
import { linkCls } from "@/components/ui";
import { cn } from "@/lib/utils";

export type WoRow = {
  id: string;
  title: string;
  priority: WoPriority;
  status: WoStatus;
  dueDate: Date | null;
  property?: { id: string; name: string };
  vendor?: { name: string } | null;
};

export function OpenWorkOrdersTable({ rows, showProperty }: { rows: WoRow[]; showProperty?: boolean }) {
  return (
    <table className="w-full text-sm" data-testid="open-work-orders">
      <thead className="text-left text-xs uppercase text-gray-500">
        <tr>
          <th className="pb-2">Work order</th>
          {showProperty && <th className="pb-2">Property</th>}
          <th className="pb-2">Priority</th>
          <th className="pb-2">Status</th>
          <th className="pb-2">Vendor</th>
          <th className="pb-2">Deadline</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100">
        {rows.map((w) => {
          const overdue = isOverdue(w);
          return (
            <tr key={w.id} className={cn(overdue && "bg-red-50")}>
              <td className="py-2 pr-2"><Link href={`/work-orders/${w.id}`} className={cn(linkCls, "font-medium")}>{w.title}</Link></td>
              {showProperty && <td className="py-2 pr-2">{w.property && <Link href={`/properties/${w.property.id}`} className="text-gray-700 hover:underline">{w.property.name}</Link>}</td>}
              <td className="py-2 pr-2"><PriorityBadge priority={w.priority} /></td>
              <td className="py-2 pr-2"><StatusBadge status={w.status} /></td>
              <td className="py-2 pr-2">{w.vendor?.name ?? <span className="text-gray-400">Unassigned</span>}</td>
              <td className="whitespace-nowrap py-2">
                {w.dueDate ? (
                  <span className="inline-flex items-center gap-2">
                    <span className={cn(overdue && "font-medium text-red-700")}>{fmtDate(w.dueDate)}</span>
                    {overdue && <OverdueBadge due={w.dueDate} />}
                  </span>
                ) : (
                  <span className="text-gray-400">—</span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
