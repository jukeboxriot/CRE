import Link from "next/link";
import { Badge } from "@/components/ui";
import { cn } from "@/lib/utils";
import { fmtMessageTime } from "@/lib/sms/templates";
import { counterparty, type ConversationView } from "@/lib/sms/queries";

/** Left-hand list of threads; the selected one is highlighted. */
export default function ConversationList({ items, selectedId, href }: { items: ConversationView[]; selectedId?: string; href: (id: string) => string }) {
  if (items.length === 0) return <p className="p-4 text-sm text-gray-500">No text conversations.</p>;
  return (
    <ul className="divide-y divide-gray-100" data-testid="conversation-list">
      {items.map((c) => {
        const who = counterparty(c);
        const last = c.messages[c.messages.length - 1];
        const unanswered = last?.direction === "INBOUND";
        return (
          <li key={c.id}>
            <Link
              href={href(c.id)}
              data-testid="conversation-item"
              data-conversation-id={c.id}
              className={cn("block px-4 py-3 hover:bg-gray-50", c.id === selectedId && "bg-blue-50 hover:bg-blue-50")}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate font-medium text-gray-900">{who.name}</span>
                <span className="shrink-0 text-[11px] text-gray-500">{last ? fmtMessageTime(last.createdAt) : ""}</span>
              </div>
              <div className="truncate text-xs text-gray-500">{c.workOrder ? `WO: ${c.workOrder.title}` : c.property ? `${c.property.name}${c.unit ? ` · Suite ${c.unit.unitNumber}` : ""}` : who.sub}</div>
              <div className="mt-1 flex items-center gap-2">
                {unanswered && <Badge tone="amber">Needs reply</Badge>}
                {who.kind === "unknown" && !c.property && <Badge tone="red">Unmatched</Badge>}
                {who.kind === "vendor" && <Badge tone="blue">Vendor</Badge>}
                <span className="truncate text-xs text-gray-600">{last ? `${last.direction === "OUTBOUND" ? "You: " : ""}${last.body}` : ""}</span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
