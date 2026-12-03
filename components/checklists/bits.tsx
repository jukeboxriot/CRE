import { Badge } from "@/components/ui";
import { CHECKLIST_TYPE_LABEL, type ChecklistKind } from "@/lib/checklists";
import { cn } from "@/lib/utils";

export function ProgressBar({ done, total, failed = 0, className }: { done: number; total: number; failed?: number; className?: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className={cn("flex items-center gap-2", className)} data-testid="progress" data-done={done} data-total={total}>
      <div className="h-2 w-28 overflow-hidden rounded-full bg-gray-200">
        <div className={cn("h-full rounded-full", failed ? "bg-amber-500" : "bg-green-600")} style={{ width: `${pct}%` }} />
      </div>
      <span className="whitespace-nowrap text-xs text-gray-600">{done}/{total}</span>
    </div>
  );
}

export function RunStatusBadge({ completedAt, done }: { completedAt: Date | null; done: number }) {
  if (completedAt) return <Badge tone="green">Completed</Badge>;
  return done === 0 ? <Badge tone="gray">Not started</Badge> : <Badge tone="blue">In progress</Badge>;
}

export const TypeBadge = ({ type }: { type: ChecklistKind }) => <Badge tone="gray">{CHECKLIST_TYPE_LABEL[type]}</Badge>;
