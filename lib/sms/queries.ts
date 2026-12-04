import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatPhone } from "./phone";

export const CONVERSATION_INCLUDE = {
  vendor: { select: { id: true, name: true, smsOptIn: true } },
  tenantContact: { select: { id: true, name: true, role: true, smsOptIn: true, lease: { select: { id: true, tenantName: true, unitId: true } } } },
  workOrder: { select: { id: true, title: true, status: true } },
  property: { select: { id: true, name: true } },
  unit: { select: { id: true, unitNumber: true } },
  messages: { orderBy: { createdAt: "asc" }, include: { sentBy: { select: { name: true, email: true } } } },
} satisfies Prisma.ConversationInclude;

export type ConversationView = Prisma.ConversationGetPayload<{ include: typeof CONVERSATION_INCLUDE }> & { optedOut: boolean };

export async function loadConversations(where: Prisma.ConversationWhereInput, take = 100): Promise<ConversationView[]> {
  const convs = await prisma.conversation.findMany({ where, include: CONVERSATION_INCLUDE, orderBy: { lastMessageAt: "desc" }, take });
  const phones = [...new Set(convs.map((c) => c.phone))];
  const orgIds = [...new Set(convs.map((c) => c.organizationId))];
  const outs = phones.length ? await prisma.smsOptOut.findMany({ where: { phone: { in: phones }, organizationId: { in: orgIds } }, select: { phone: true, organizationId: true } }) : [];
  const set = new Set(outs.map((o) => `${o.organizationId}|${o.phone}`));
  return convs.map((c) => ({ ...c, optedOut: set.has(`${c.organizationId}|${c.phone}`) }));
}

/** "Capital City Mechanical (vendor)", "Maria Lopez · Taqueria Sol", or the number for unknown senders. */
export function counterparty(c: Pick<ConversationView, "vendor" | "tenantContact" | "phone">): { name: string; sub: string; kind: "vendor" | "tenant" | "unknown" } {
  if (c.vendor) return { name: c.vendor.name, sub: `Vendor · ${formatPhone(c.phone)}`, kind: "vendor" };
  if (c.tenantContact)
    return { name: c.tenantContact.name, sub: `${c.tenantContact.lease.tenantName}${c.tenantContact.role ? ` (${c.tenantContact.role})` : ""} · ${formatPhone(c.phone)}`, kind: "tenant" };
  return { name: formatPhone(c.phone), sub: "Unknown number", kind: "unknown" };
}
