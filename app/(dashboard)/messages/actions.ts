"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getOrganization } from "@/lib/org";
import { smsBodySchema } from "@/lib/validation";
import { sendText, handleInbound, createWorkOrderFromText } from "@/lib/sms/service";
import { smsConfig } from "@/lib/sms/config";
import { normalizePhone, isE164 } from "@/lib/sms/phone";
import { notifyWorkOrder } from "@/lib/sms/notify";
import type { FormState } from "@/components/form";

const refresh = () => revalidatePath("/", "layout");

function values(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$ACTION")) out[k] = v;
  return out;
}

function body(fd: FormData): { body: string } | { state: FormState } {
  const r = smsBodySchema.safeParse(values(fd));
  if (r.success) return r.data;
  return { state: { error: "Please fix the highlighted fields.", fieldErrors: r.error.flatten().fieldErrors as Record<string, string[]>, values: values(fd) } };
}

async function ownedConversation(id: string) {
  const org = await getOrganization();
  return prisma.conversation.findFirst({ where: { id, organizationId: org.id } });
}

/** Reply in an existing thread (work order, property, vendor or unmatched). */
export async function sendReply(conversationId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const conv = await ownedConversation(conversationId);
  if (!conv) return { error: "Conversation not found." };
  const b = body(fd);
  if ("state" in b) return b.state;
  const user = await getCurrentUser();
  const r = await sendText({ organizationId: conv.organizationId, to: conv.phone, body: b.body, kind: "reply", conversationId: conv.id, sentById: user.id });
  refresh();
  if (!r.ok) return { error: r.error, values: values(fd) };
  return undefined;
}

/** Start a text thread from a work order with its vendor or a tenant contact on the property. */
export async function startWorkOrderText(workOrderId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const org = await getOrganization();
  const wo = await prisma.workOrder.findFirst({ where: { id: workOrderId, organizationId: org.id }, select: { id: true, propertyId: true, unitId: true, vendorId: true } });
  if (!wo) return { error: "Work order not found." };
  const v = values(fd);
  const b = body(fd);
  if ("state" in b) return b.state;
  const [type, id] = (v.recipient ?? "").split(":");
  const user = await getCurrentUser();
  let to: string | null = null;
  let links: Parameters<typeof sendText>[0]["links"] = { workOrderId: wo.id, propertyId: wo.propertyId, unitId: wo.unitId };
  if (type === "vendor") {
    const vendor = await prisma.vendor.findFirst({ where: { id, organizationId: org.id } });
    if (!vendor) return { error: "Vendor not found.", values: v };
    if (!vendor.smsOptIn) return { error: `${vendor.name} hasn't opted in to texts. Turn on texting on the vendor first.`, values: v };
    to = vendor.phone;
    links = { ...links, vendorId: vendor.id };
  } else if (type === "contact") {
    const c = await prisma.tenantContact.findFirst({ where: { id, lease: { propertyId: wo.propertyId, property: { organizationId: org.id } } } });
    if (!c) return { error: "Tenant contact not found.", values: v };
    if (!c.smsOptIn && c.id !== (await prisma.workOrder.findUnique({ where: { id: wo.id }, select: { reportedByContactId: true } }))?.reportedByContactId)
      return { error: `${c.name} hasn't opted in to texts.`, values: v };
    to = c.phone;
    links = { ...links, tenantContactId: c.id };
  } else {
    return { error: "Please fix the highlighted fields.", fieldErrors: { recipient: ["Choose who to text"] }, values: v };
  }
  if (!isE164(to)) return { error: "That recipient has no mobile number.", values: v };
  const r = await sendText({ organizationId: org.id, to, body: b.body, kind: "reply", links, sentById: user.id });
  refresh();
  return r.ok ? undefined : { error: r.error, values: v };
}

/** Start a property-level thread (no work order) with a tenant contact. */
export async function startPropertyText(propertyId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const org = await getOrganization();
  const v = values(fd);
  const b = body(fd);
  if ("state" in b) return b.state;
  const c = await prisma.tenantContact.findFirst({
    where: { id: v.contactId ?? "", lease: { propertyId, property: { organizationId: org.id } } },
    include: { lease: { select: { unitId: true } } },
  });
  if (!c) return { error: "Please fix the highlighted fields.", fieldErrors: { contactId: ["Choose a tenant contact"] }, values: v };
  if (!c.smsOptIn) return { error: `${c.name} hasn't opted in to texts.`, values: v };
  if (!isE164(c.phone)) return { error: `${c.name} has no mobile number.`, values: v };
  const user = await getCurrentUser();
  const r = await sendText({ organizationId: org.id, to: c.phone, body: b.body, kind: "reply", links: { propertyId, unitId: c.lease.unitId, tenantContactId: c.id }, sentById: user.id });
  refresh();
  if (!r.ok) return { error: r.error, values: v };
  redirect(`/properties/${propertyId}/messages?c=${r.conversationId}`);
}

export async function archiveConversation(conversationId: string, archive: boolean, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await ownedConversation(conversationId))) return { error: "Conversation not found." };
  await prisma.conversation.update({ where: { id: conversationId }, data: { archivedAt: archive ? new Date() : null } });
  refresh();
  return undefined;
}

/**
 * Triage an unmatched text: file it under a property (and suite), optionally turning it into a work order.
 * target = "<propertyId>" or "<propertyId>|<unitId>".
 */
export async function triageConversation(conversationId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const conv = await ownedConversation(conversationId);
  if (!conv) return { error: "Conversation not found." };
  const v = values(fd);
  const [propertyId, unitId] = (v.target ?? "").split("|");
  const org = await getOrganization();
  const property = await prisma.property.findFirst({ where: { id: propertyId ?? "", organizationId: org.id }, select: { id: true } });
  if (!property) return { error: "Please fix the highlighted fields.", fieldErrors: { target: ["Choose a property"] }, values: v };
  if (unitId && !(await prisma.unit.findFirst({ where: { id: unitId, propertyId: property.id }, select: { id: true } }))) return { error: "That suite isn't part of the property.", values: v };
  const user = await getCurrentUser();
  let workOrderId: string | null = null;
  if (v.createWorkOrder === "on") {
    const inbound = await prisma.message.findMany({ where: { conversationId, direction: "INBOUND" }, orderBy: { createdAt: "asc" }, select: { body: true } });
    const text = inbound.map((m) => m.body).join("\n").trim() || "Texted-in request";
    const wo = await createWorkOrderFromText({
      organizationId: org.id,
      createdById: user.id,
      propertyId: property.id,
      unitId: unitId || null,
      text,
      title: v.title,
      reportedByContactId: conv.tenantContactId,
      eventMessage: `Created from a text from ${conv.phone}`,
    });
    workOrderId = wo.id;
  }
  await prisma.$transaction([
    prisma.conversation.update({ where: { id: conv.id }, data: { propertyId: property.id, unitId: unitId || null, ...(workOrderId ? { workOrderId } : {}) } }),
    prisma.message.updateMany({ where: { conversationId: conv.id }, data: { propertyId: property.id, ...(workOrderId ? { workOrderId } : {}) } }),
  ]);
  if (workOrderId) await notifyWorkOrder(workOrderId, null, { userId: user.id });
  refresh();
  redirect(workOrderId ? `/work-orders/${workOrderId}` : `/properties/${property.id}/messages?c=${conv.id}`);
}

/** Save an unknown sender as a tenant contact on a lease; the thread moves to that tenant's property. */
export async function saveSenderAsContact(conversationId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const conv = await ownedConversation(conversationId);
  if (!conv) return { error: "Conversation not found." };
  const v = values(fd);
  const org = await getOrganization();
  const name = (v.name ?? "").trim();
  if (!name) return { error: "Please fix the highlighted fields.", fieldErrors: { name: ["Name is required"] }, values: v };
  const lease = await prisma.lease.findFirst({ where: { id: v.leaseId ?? "", property: { organizationId: org.id } }, select: { id: true, propertyId: true, unitId: true } });
  if (!lease) return { error: "Please fix the highlighted fields.", fieldErrors: { leaseId: ["Choose a tenant"] }, values: v };
  const contact = await prisma.tenantContact.create({ data: { leaseId: lease.id, name: name.slice(0, 200), phone: conv.phone, smsOptIn: v.smsOptIn === "on" } });
  await prisma.$transaction([
    prisma.conversation.update({
      where: { id: conv.id },
      data: { tenantContactId: contact.id, propertyId: conv.propertyId ?? lease.propertyId, unitId: conv.unitId ?? lease.unitId },
    }),
    prisma.message.updateMany({ where: { conversationId: conv.id }, data: { tenantContactId: contact.id, propertyId: conv.propertyId ?? lease.propertyId } }),
  ]);
  refresh();
  redirect(`/messages?c=${conv.id}`);
}

/** Dev only: pretend a phone texted the platform's number. Runs exactly the same code as the Twilio webhook. */
export async function simulateInbound(_prev: FormState, fd: FormData): Promise<FormState> {
  const cfg = smsConfig();
  if (!cfg.simulateEnabled) return { error: "Simulated texts are only available with the mock SMS driver in development." };
  const v = values(fd);
  const from = normalizePhone(v.from);
  const fieldErrors: Record<string, string[]> = {};
  if (!from) fieldErrors.from = ["Enter a valid phone number"];
  if (!(v.body ?? "").trim()) fieldErrors.body = ["Type the text message"];
  if (Object.keys(fieldErrors).length) return { error: "Please fix the highlighted fields.", fieldErrors, values: v };
  const org = await getOrganization();
  const user = await getCurrentUser();
  const r = await handleInbound({ organizationId: org.id, createdById: user.id, from: from!, to: cfg.fromNumber, body: v.body });
  refresh();
  if (r.decision === "new_request" && r.workOrderId) redirect(`/work-orders/${r.workOrderId}?texted=1`);
  redirect(`/messages?c=${r.conversationId}&sim=${r.decision ?? ""}`);
}
