import { Badge } from "@/components/ui";
import { PRIORITY_COLOR, PRIORITY_LABEL, STATUS_LABEL, daysOverdue, type WoPriority, type WoStatus } from "@/lib/work-orders";

const statusTone: Record<WoStatus, "gray" | "blue" | "amber" | "green" | "red"> = {
  DRAFT: "gray",
  OPEN: "blue",
  BID_REQUESTED: "amber",
  PENDING_VENDOR: "amber",
  IN_PROGRESS: "blue",
  COMPLETED: "green",
  CANCELLED: "gray",
};

export const StatusBadge = ({ status }: { status: WoStatus }) => <Badge tone={statusTone[status]}>{STATUS_LABEL[status]}</Badge>;

export function PriorityBadge({ priority }: { priority: WoPriority }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700">
      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: PRIORITY_COLOR[priority] }} />
      {PRIORITY_LABEL[priority]}
    </span>
  );
}

export const OverdueBadge = ({ due }: { due: Date }) => <Badge tone="red">Overdue {daysOverdue(due)}d</Badge>;

export function PriorityLegend() {
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs text-gray-600">
      {(Object.keys(PRIORITY_LABEL) as WoPriority[]).map((p) => (
        <span key={p} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-full border border-white shadow ring-1 ring-gray-300" style={{ background: PRIORITY_COLOR[p] }} />
          {PRIORITY_LABEL[p]}
        </span>
      ))}
    </div>
  );
}
