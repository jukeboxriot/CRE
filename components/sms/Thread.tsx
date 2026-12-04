import Link from "next/link";
import { Form, SubmitButton, TextAreaField, ActionButton, type FormAction } from "@/components/form";
import { Badge, linkCls } from "@/components/ui";
import { cn } from "@/lib/utils";
import { fmtMessageTime } from "@/lib/sms/templates";
import { counterparty, type ConversationView } from "@/lib/sms/queries";
import { STATUS_LABEL } from "@/lib/work-orders";

const statusTone = { QUEUED: "gray", SENT: "blue", DELIVERED: "green", UNDELIVERED: "red", FAILED: "red", RECEIVED: "gray" } as const;
const statusLabel = { QUEUED: "Queued", SENT: "Sent", DELIVERED: "Delivered", UNDELIVERED: "Undelivered", FAILED: "Failed", RECEIVED: "Received" } as const;
const kindLabel: Record<string, string> = {
  vendor_assigned: "Assignment",
  vendor_update: "Update",
  vendor_unassigned: "Reassigned",
  tenant_status: "Status update",
  request_ack: "Auto-reply",
  keyword: "Keyword",
  request: "New request",
};

export function ThreadHeader({ c, showContext = true }: { c: ConversationView; showContext?: boolean }) {
  const who = counterparty(c);
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <div className="font-semibold text-gray-900" data-testid="thread-name">{who.name}</div>
        <div className="text-xs text-gray-500">{who.sub}</div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {showContext && c.workOrder && (
          <Link href={`/work-orders/${c.workOrder.id}`} className={linkCls} data-testid="thread-wo-link">
            {c.workOrder.title} <span className="text-gray-500">({STATUS_LABEL[c.workOrder.status]})</span>
          </Link>
        )}
        {showContext && !c.workOrder && c.property && (
          <Link href={`/properties/${c.property.id}/messages?c=${c.id}`} className={linkCls}>{c.property.name}{c.unit ? ` · Suite ${c.unit.unitNumber}` : ""}</Link>
        )}
        {who.kind === "unknown" && !c.property && <Badge tone="amber">Unmatched</Badge>}
        {c.optedOut && <Badge tone="red">Opted out (STOP)</Badge>}
        {c.archivedAt && <Badge>Archived</Badge>}
      </div>
    </div>
  );
}

export function MessageList({ c }: { c: ConversationView }) {
  return (
    <ol className="my-3 max-h-[28rem] space-y-2 overflow-y-auto rounded-md bg-gray-50 p-3" data-testid="sms-messages">
      {c.messages.length === 0 && <li className="text-sm text-gray-500">No messages yet.</li>}
      {c.messages.map((m) => {
        const out = m.direction === "OUTBOUND";
        return (
          <li key={m.id} className={cn("flex", out ? "justify-end" : "justify-start")} data-testid="sms-message" data-direction={m.direction} data-status={m.status} data-kind={m.kind ?? ""}>
            <div className={cn("max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm", out ? "rounded-br-sm bg-gray-900 text-white" : "rounded-bl-sm border border-gray-200 bg-white text-gray-900")}>
              <div className="whitespace-pre-line break-words" data-testid="sms-body">{m.body}</div>
              <div className={cn("mt-1 flex flex-wrap items-center gap-x-2 text-[11px]", out ? "text-gray-300" : "text-gray-500")}>
                <span>{fmtMessageTime(m.createdAt)}</span>
                {out && <span>{m.kind === "reply" && m.sentBy ? `by ${m.sentBy.name ?? m.sentBy.email}` : "automatic"}</span>}
                {m.kind && kindLabel[m.kind] && <span>· {kindLabel[m.kind]}</span>}
                {out && <Badge tone={statusTone[m.status]}>{statusLabel[m.status]}</Badge>}
              </div>
              {m.errorMessage && <div className="mt-1 text-[11px] text-red-300">{m.errorMessage}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function ReplyForm({ action, disabled }: { action: FormAction; disabled?: string }) {
  if (disabled) return <p className="text-xs text-gray-500">{disabled}</p>;
  return (
    <Form action={action} className="space-y-2">
      <TextAreaField label="Reply by text" name="body" rows={2} mono={false} placeholder="Type a text message…" />
      <div><SubmitButton pendingText="Sending…">Send text</SubmitButton></div>
    </Form>
  );
}

/** A whole thread: header, bubbles, reply box. */
export default function Thread({
  c,
  reply,
  archive,
  showContext = true,
  className,
}: {
  c: ConversationView;
  reply: FormAction;
  archive?: FormAction;
  showContext?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("rounded-lg border border-gray-200 bg-white p-4", className)} data-testid="sms-thread" data-conversation-id={c.id}>
      <ThreadHeader c={c} showContext={showContext} />
      <MessageList c={c} />
      <ReplyForm action={reply} disabled={c.optedOut ? "This number texted STOP. You can't text it until it replies START." : undefined} />
      {archive && (
        <div className="mt-2 text-right">
          <ActionButton small label={c.archivedAt ? "Move back to inbox" : "Archive"} action={archive} />
        </div>
      )}
    </div>
  );
}
