import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { leaseState } from "@/lib/calc";
import { normalizePhone } from "./phone";
import { classifyKeyword, stripNewPrefix } from "./keywords";
import { decideInbound, mapProviderStatus, shouldApplyStatus, type InboundDecision, type RecentThread } from "./routing";
import { smsConfig } from "./config";
import { getSmsDriver } from "./drivers";
import { HELP_TEXT, OPT_OUT_FOOTER, START_TEXT, STOP_TEXT, guessCategory, guessPriority, requestAckText, titleFromRequest, woRef } from "./templates";
import { STATUS_LABEL } from "@/lib/work-orders";

/**
 * SMS service: every outbound and inbound text is a Message row in a Conversation (one per phone number per
 * work order, or per property when there's no work order). The provider driver (mock / twilio) only transports.
 */

export type ThreadLinks = {
  workOrderId?: string | null;
  propertyId?: string | null;
  unitId?: string | null;
  tenantContactId?: string | null;
  vendorId?: string | null;
};

export async function isOptedOut(organizationId: string, phone: string) {
  return !!(await prisma.smsOptOut.findUnique({ where: { organizationId_phone: { organizationId, phone } }, select: { id: true } }));
}

/** One conversation per number per work order; without a work order, one per number per property (or per vendor / unmatched). */
export async function findOrCreateConversation(organizationId: string, phone: string, links: ThreadLinks) {
  const where: Prisma.ConversationWhereInput = { organizationId, phone, workOrderId: links.workOrderId ?? null };
  if (!links.workOrderId) {
    where.propertyId = links.propertyId ?? null;
    if (!links.propertyId) where.vendorId = links.vendorId ?? null;
  }
  const existing = await prisma.conversation.findFirst({ where, orderBy: { lastMessageAt: "desc" } });
  if (existing) {
    // Fill in links we learned since (e.g. the tenant contact), never overwrite.
    const fill: Prisma.ConversationUncheckedUpdateInput = {};
    for (const k of ["propertyId", "unitId", "tenantContactId", "vendorId"] as const) if (!existing[k] && links[k]) fill[k] = links[k];
    if (existing.archivedAt) fill.archivedAt = null;
    return Object.keys(fill).length ? prisma.conversation.update({ where: { id: existing.id }, data: fill }) : existing;
  }
  return prisma.conversation.create({
    data: {
      organizationId,
      phone,
      workOrderId: links.workOrderId ?? null,
      propertyId: links.propertyId ?? null,
      unitId: links.unitId ?? null,
      tenantContactId: links.tenantContactId ?? null,
      vendorId: links.vendorId ?? null,
    },
  });
}

export type SendOptions = {
  organizationId: string;
  to: string;
  body: string;
  kind: string;
  links?: ThreadLinks;
  conversationId?: string;
  sentById?: string | null;
  /** Keyword confirmations (STOP_TEXT) go out even to a number that just opted out. */
  ignoreOptOut?: boolean;
};

export type SendOutcome = { ok: true; messageId: string; conversationId: string } | { ok: false; error: string; messageId?: string; conversationId?: string };

export async function sendText(o: SendOptions): Promise<SendOutcome> {
  const to = normalizePhone(o.to);
  if (!to) return { ok: false, error: `"${o.to}" isn't a valid mobile number.` };
  const body = o.body.trim();
  if (!body) return { ok: false, error: "The message is empty." };
  if (body.length > 1500) return { ok: false, error: "Keep texts under 1,500 characters." };
  if (!o.ignoreOptOut && (await isOptedOut(o.organizationId, to))) return { ok: false, error: "This number texted STOP. It can't be texted until it replies START." };

  const cfg = smsConfig();
  const conv = o.conversationId
    ? await prisma.conversation.findFirstOrThrow({ where: { id: o.conversationId, organizationId: o.organizationId } })
    : await findOrCreateConversation(o.organizationId, to, o.links ?? {});
  const firstOutbound = (await prisma.message.count({ where: { conversationId: conv.id, direction: "OUTBOUND" } })) === 0;
  const fullBody = firstOutbound && o.kind !== "keyword" && !/reply stop/i.test(body) ? `${body} ${OPT_OUT_FOOTER}` : body;
  const from = cfg.fromNumber || "+15555550100";
  const msg = await prisma.message.create({
    data: {
      organizationId: o.organizationId,
      conversationId: conv.id,
      direction: "OUTBOUND",
      status: "QUEUED",
      body: fullBody,
      fromNumber: from,
      toNumber: to,
      kind: o.kind,
      provider: cfg.driver,
      workOrderId: conv.workOrderId,
      propertyId: conv.propertyId,
      tenantContactId: conv.tenantContactId,
      vendorId: conv.vendorId,
      sentById: o.sentById ?? null,
    },
  });
  await prisma.conversation.update({ where: { id: conv.id }, data: { lastMessageAt: msg.createdAt, archivedAt: null } });

  const res = await getSmsDriver(cfg).send({
    to,
    from,
    body: fullBody,
    statusCallback: cfg.driver === "twilio" && cfg.webhookBaseUrl ? `${cfg.webhookBaseUrl}/api/sms/status` : undefined,
  });
  if (res.ok) {
    await prisma.message.update({ where: { id: msg.id }, data: { status: res.status, providerSid: res.sid } });
    return { ok: true, messageId: msg.id, conversationId: conv.id };
  }
  await prisma.message.update({ where: { id: msg.id }, data: { status: "FAILED", errorCode: res.errorCode ?? null, errorMessage: res.errorMessage } });
  console.error(`[sms] send to ${to} failed: ${res.errorMessage}`);
  return { ok: false, error: `Text failed: ${res.errorMessage}`, messageId: msg.id, conversationId: conv.id };
}

/** Provider delivery receipts (Twilio StatusCallback). */
export async function applyStatusCallback(sid: string, providerStatus: string, errorCode?: string | null, errorMessage?: string | null) {
  const next = mapProviderStatus(providerStatus);
  if (!next) return { updated: false };
  const msg = await prisma.message.findUnique({ where: { providerSid: sid }, select: { id: true, status: true } });
  if (!msg || !shouldApplyStatus(msg.status, next)) return { updated: false };
  await prisma.message.update({
    where: { id: msg.id },
    data: { status: next, ...(errorCode ? { errorCode, errorMessage: errorMessage ?? `Provider error ${errorCode}` } : {}) },
  });
  return { updated: true };
}

export type InboundResult = {
  duplicate?: boolean;
  decision?: InboundDecision["type"];
  conversationId?: string;
  messageId?: string;
  workOrderId?: string;
  keyword?: string;
};

/** Handle one inbound text (from the Twilio webhook or the dev simulator). */
export async function handleInbound(p: { organizationId: string; createdById: string; from: string; to?: string | null; body: string; sid?: string | null }): Promise<InboundResult> {
  const cfg = smsConfig();
  const org = p.organizationId;
  if (p.sid && (await prisma.message.findUnique({ where: { providerSid: p.sid }, select: { id: true } }))) return { duplicate: true };
  const from = normalizePhone(p.from) ?? p.from.trim();
  const to = normalizePhone(p.to) ?? cfg.fromNumber ?? "";
  const rawBody = (p.body ?? "").slice(0, 1600);

  const [vendor, contacts, recentConv] = await Promise.all([
    prisma.vendor.findFirst({ where: { organizationId: org, phone: from }, select: { id: true } }),
    prisma.tenantContact.findMany({
      where: { phone: from, lease: { property: { organizationId: org } } },
      include: { lease: { select: { startDate: true, endDate: true, unitId: true, propertyId: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.conversation.findFirst({
      where: { organizationId: org, phone: from },
      orderBy: { lastMessageAt: "desc" },
      include: { workOrder: { select: { status: true } } },
    }),
  ]);
  const recent: RecentThread | null = recentConv
    ? {
        conversationId: recentConv.id,
        workOrderId: recentConv.workOrderId,
        workOrderOpen: !!recentConv.workOrder && !["COMPLETED", "CANCELLED"].includes(recentConv.workOrder.status),
        lastMessageAt: recentConv.lastMessageAt,
        archived: !!recentConv.archivedAt,
        kind: recentConv.vendorId ? "vendor" : recentConv.tenantContactId ? "tenant" : "unmatched",
      }
    : null;
  const keyword = classifyKeyword(rawBody);
  const { forceNew, text } = stripNewPrefix(rawBody);
  const decision = decideInbound({
    keyword,
    forceNew,
    vendorId: vendor?.id ?? null,
    contacts: contacts.map((c) => ({ id: c.id, leaseActive: leaseState(c.lease) === "active", propertyId: c.lease.propertyId, unitId: c.lease.unitId })),
    recent,
  });

  const record = async (conversationId: string, kind: string, workOrderId?: string | null) => {
    const conv = await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } });
    const m = await prisma.message.create({
      data: {
        organizationId: org,
        conversationId,
        direction: "INBOUND",
        status: "RECEIVED",
        body: rawBody,
        fromNumber: from,
        toNumber: to,
        kind,
        provider: p.sid ? cfg.driver : "simulator",
        providerSid: p.sid ?? null,
        workOrderId: workOrderId ?? conv.workOrderId,
        propertyId: conv.propertyId,
        tenantContactId: conv.tenantContactId,
        vendorId: conv.vendorId,
      },
    });
    await prisma.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: m.createdAt, archivedAt: null } });
    return m;
  };
  const contactLinks = () => {
    const c = contacts.find((x) => leaseState(x.lease) === "active") ?? contacts[0];
    return c ? { tenantContactId: c.id, propertyId: c.lease.propertyId, unitId: c.lease.unitId } : {};
  };

  switch (decision.type) {
    case "keyword": {
      const convId = decision.conversationId ?? (await findOrCreateConversation(org, from, vendor ? { vendorId: vendor.id } : contactLinks())).id;
      const m = await record(convId, "keyword");
      if (decision.keyword === "STOP") {
        await prisma.smsOptOut.upsert({
          where: { organizationId_phone: { organizationId: org, phone: from } },
          update: { keyword: rawBody.trim().toUpperCase().slice(0, 30) },
          create: { organizationId: org, phone: from, keyword: rawBody.trim().toUpperCase().slice(0, 30) },
        });
      } else if (decision.keyword === "START") {
        await prisma.smsOptOut.deleteMany({ where: { organizationId: org, phone: from } });
      }
      // Twilio's Advanced Opt-Out answers STOP / START / HELP on real numbers; the mock driver imitates it.
      if (cfg.driver === "mock") {
        const reply = decision.keyword === "STOP" ? STOP_TEXT : decision.keyword === "START" ? START_TEXT : HELP_TEXT;
        await sendText({ organizationId: org, to: from, body: reply, kind: "keyword", conversationId: convId, ignoreOptOut: true });
      }
      return { decision: "keyword", keyword: decision.keyword, conversationId: convId, messageId: m.id };
    }
    case "reply": {
      const m = await record(decision.conversationId, "inbound");
      return { decision: "reply", conversationId: decision.conversationId, messageId: m.id, workOrderId: m.workOrderId ?? undefined };
    }
    case "vendor_thread": {
      const conv = await findOrCreateConversation(org, from, { vendorId: decision.vendorId });
      const m = await record(conv.id, "inbound");
      return { decision: "vendor_thread", conversationId: conv.id, messageId: m.id };
    }
    case "unmatched": {
      const conv = await findOrCreateConversation(org, from, {});
      const m = await record(conv.id, "inbound");
      return { decision: "unmatched", conversationId: conv.id, messageId: m.id };
    }
    case "new_request": {
      const contact = contacts.find((c) => c.id === decision.contactId)!;
      const wo = await createWorkOrderFromText({
        organizationId: org,
        createdById: p.createdById,
        propertyId: contact.lease.propertyId,
        unitId: contact.lease.unitId,
        text: text || rawBody,
        reportedByContactId: contact.id,
        eventMessage: `Texted in by ${contact.name} (${from})`,
      });
      const conv = await findOrCreateConversation(org, from, { workOrderId: wo.id, propertyId: contact.lease.propertyId, unitId: contact.lease.unitId, tenantContactId: contact.id });
      const m = await record(conv.id, "request", wo.id);
      const ack = await sendText({ organizationId: org, to: from, body: requestAckText(wo, contact.name.split(/\s+/)[0]), kind: "request_ack", conversationId: conv.id });
      if (!ack.ok) console.warn(`[sms] request ack not sent: ${ack.error}`);
      return { decision: "new_request", conversationId: conv.id, messageId: m.id, workOrderId: wo.id };
    }
  }
}

/** A work order from a texted-in request (also used when triaging an unmatched text). */
export async function createWorkOrderFromText(p: {
  organizationId: string;
  createdById: string;
  propertyId: string;
  unitId?: string | null;
  text: string;
  title?: string;
  reportedByContactId?: string | null;
  eventMessage: string;
}) {
  const wo = await prisma.workOrder.create({
    data: {
      organizationId: p.organizationId,
      propertyId: p.propertyId,
      unitId: p.unitId ?? null,
      title: p.title?.trim() || titleFromRequest(p.text),
      description: p.text,
      status: "OPEN",
      priority: guessPriority(p.text),
      category: guessCategory(p.text) ?? null,
      source: "sms",
      reportedByContactId: p.reportedByContactId ?? null,
      createdById: p.createdById,
    },
    select: { id: true, title: true, status: true },
  });
  await prisma.workOrderEvent.create({
    data: { workOrderId: wo.id, type: "CREATED", toStatus: "OPEN", message: `${p.eventMessage}. Status ${STATUS_LABEL.OPEN} (${woRef(wo.id)})`, createdById: p.createdById },
  });
  return wo;
}
