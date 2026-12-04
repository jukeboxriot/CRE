import type { Keyword } from "./keywords";

/** How long a reply still belongs to the last thread a number was in. */
export const TENANT_REPLY_WINDOW_H = 72;
export const VENDOR_REPLY_WINDOW_H = 24 * 30;
export const UNMATCHED_REPLY_WINDOW_H = 24 * 14;

export type ContactMatch = { id: string; leaseActive: boolean; propertyId: string; unitId: string };
export type RecentThread = {
  conversationId: string;
  workOrderId: string | null;
  workOrderOpen: boolean;
  lastMessageAt: Date;
  archived: boolean;
  kind: "tenant" | "vendor" | "unmatched";
};

export type InboundDecision =
  | { type: "keyword"; keyword: Keyword; conversationId: string | null }
  | { type: "reply"; conversationId: string }
  | { type: "new_request"; contactId: string }
  | { type: "vendor_thread"; vendorId: string }
  | { type: "unmatched" };

/** Pick the tenant contact for a number: active leases first, then any. */
export function pickContact(contacts: ContactMatch[]): ContactMatch | null {
  return contacts.find((c) => c.leaseActive) ?? contacts[0] ?? null;
}

/**
 * Decide what an inbound text is.
 *  - STOP / START / HELP keywords are handled as keywords (logged on the latest thread for that number).
 *  - A matched vendor (checked first, since vendors text about the jobs they were sent) continues their latest thread,
 *    otherwise opens a general vendor thread.
 *  - A matched tenant continues a recent thread about an open work order (or a recent property chat); otherwise,
 *    or when the text starts with "NEW", it's a new maintenance request that becomes a work order.
 *  - Unknown numbers land in the unmatched inbox (continuing their recent unmatched thread if there is one).
 */
export function decideInbound(input: {
  keyword: Keyword | null;
  forceNew: boolean;
  vendorId: string | null;
  contacts: ContactMatch[];
  recent: RecentThread | null;
  now?: Date;
}): InboundDecision {
  const now = input.now ?? new Date();
  const ageH = input.recent ? (now.getTime() - input.recent.lastMessageAt.getTime()) / 3_600_000 : Infinity;
  if (input.keyword) return { type: "keyword", keyword: input.keyword, conversationId: input.recent?.conversationId ?? null };

  if (input.vendorId) {
    if (input.recent && input.recent.kind === "vendor" && ageH <= VENDOR_REPLY_WINDOW_H) return { type: "reply", conversationId: input.recent.conversationId };
    return { type: "vendor_thread", vendorId: input.vendorId };
  }

  const contact = pickContact(input.contacts);
  if (contact) {
    const r = input.recent;
    if (!input.forceNew && r && r.kind === "tenant" && !r.archived && ageH <= TENANT_REPLY_WINDOW_H && (r.workOrderId ? r.workOrderOpen : true)) {
      return { type: "reply", conversationId: r.conversationId };
    }
    return { type: "new_request", contactId: contact.id };
  }

  if (input.recent && input.recent.kind === "unmatched" && !input.recent.archived && ageH <= UNMATCHED_REPLY_WINDOW_H) {
    return { type: "reply", conversationId: input.recent.conversationId };
  }
  return { type: "unmatched" };
}

/** Twilio MessageStatus -> our status. Never move backwards from DELIVERED. */
export function mapProviderStatus(s: string | null | undefined): "QUEUED" | "SENT" | "DELIVERED" | "UNDELIVERED" | "FAILED" | null {
  switch ((s ?? "").toLowerCase()) {
    case "accepted":
    case "scheduled":
    case "queued":
    case "sending":
      return "QUEUED";
    case "sent":
      return "SENT";
    case "delivered":
    case "read":
      return "DELIVERED";
    case "undelivered":
      return "UNDELIVERED";
    case "failed":
    case "canceled":
      return "FAILED";
    default:
      return null;
  }
}

const RANK = { QUEUED: 0, SENT: 1, DELIVERED: 2, UNDELIVERED: 2, FAILED: 2, RECEIVED: 2 } as const;
export function shouldApplyStatus(current: keyof typeof RANK, next: keyof typeof RANK): boolean {
  return RANK[next] > RANK[current] || (RANK[next] === RANK[current] && current !== next && current !== "DELIVERED");
}
