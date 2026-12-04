import { prisma } from "@/lib/prisma";
import { leaseState } from "@/lib/calc";
import { isE164 } from "./phone";
import { smsConfig } from "./config";
import { sendText } from "./service";
import { tenantStatusText, vendorAssignedText, vendorChanges, vendorUnassignedText, vendorUpdateText, type VendorSnapshot } from "./templates";

/**
 * Work order notifications. Called from the work order server actions after the change is saved.
 * Never throws: a texting problem must not block saving a work order (failures are logged as FAILED messages).
 *
 * Who gets texts:
 *  - the assigned vendor, if it has a mobile number and SMS opt-in, when assigned / when status, schedule, due date,
 *    priority or scope change / when the manager ticks "Also text the vendor" on a note;
 *  - the previous vendor, when the job is reassigned away from them;
 *  - tenant contacts with SMS opt-in on the active lease(s) for the work order's suite, plus the contact who texted the
 *    request in (texting in counts as consent), on creation and on every status change.
 * Drafts never text anyone; neither does a number that texted STOP.
 */
export type NotifyOptions = { userId?: string | null; note?: string; noteToVendor?: boolean };
export type NotifySummary = { sent: number; failed: number; recipients: string[] };

const SNAPSHOT = {
  status: true,
  vendorId: true,
  scheduledDate: true,
  dueDate: true,
  priority: true,
  title: true,
  description: true,
  locationDescription: true,
} as const;

export function snapshotOf(wo: VendorSnapshot): VendorSnapshot {
  return {
    status: wo.status,
    vendorId: wo.vendorId,
    scheduledDate: wo.scheduledDate,
    dueDate: wo.dueDate,
    priority: wo.priority,
    title: wo.title,
    description: wo.description,
    locationDescription: wo.locationDescription,
  };
}

export async function notifyWorkOrder(workOrderId: string, before: VendorSnapshot | null, opts: NotifyOptions = {}): Promise<NotifySummary> {
  const summary: NotifySummary = { sent: 0, failed: 0, recipients: [] };
  try {
    const wo = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      select: {
        ...SNAPSHOT,
        id: true,
        organizationId: true,
        propertyId: true,
        unitId: true,
        source: true,
        reportedByContactId: true,
        property: { select: { name: true, address: true, city: true, state: true } },
        unit: { select: { unitNumber: true, name: true } },
        vendor: { select: { id: true, name: true, phone: true, smsOptIn: true } },
      },
    });
    if (!wo || wo.status === "DRAFT") return summary;
    const cfg = smsConfig();
    const send = async (to: string, body: string, kind: string, links: Parameters<typeof sendText>[0]["links"], label: string) => {
      const r = await sendText({ organizationId: wo.organizationId, to, body, kind, links, sentById: opts.userId ?? null });
      if (r.ok) {
        summary.sent++;
        summary.recipients.push(label);
      } else if (r.messageId) summary.failed++;
    };
    const after = snapshotOf(wo);
    const wasDraft = before?.status === "DRAFT";

    // ---- vendor
    const v = wo.vendor;
    const vendorTextable = v && v.smsOptIn && isE164(v.phone);
    if (v && vendorTextable) {
      const links = { workOrderId: wo.id, propertyId: wo.propertyId, unitId: wo.unitId, vendorId: v.id };
      if (!before || wasDraft || before.vendorId !== v.id) {
        await send(v.phone!, vendorAssignedText(wo, cfg.linkBaseUrl), "vendor_assigned", links, v.name);
      } else {
        const changes = vendorChanges(before, after);
        if (opts.note && opts.noteToVendor) changes.push(`note from the property manager: ${opts.note}`);
        if (changes.length) await send(v.phone!, vendorUpdateText(wo, changes, cfg.linkBaseUrl), "vendor_update", links, v.name);
      }
    }
    if (before?.vendorId && before.vendorId !== wo.vendorId && !wasDraft) {
      const prev = await prisma.vendor.findUnique({ where: { id: before.vendorId }, select: { id: true, name: true, phone: true, smsOptIn: true } });
      if (prev?.smsOptIn && isE164(prev.phone)) {
        await send(prev.phone!, vendorUnassignedText(wo), "vendor_unassigned", { workOrderId: wo.id, propertyId: wo.propertyId, unitId: wo.unitId, vendorId: prev.id }, prev.name);
      }
    }

    // ---- tenants: on creation (texted-in requests already got their acknowledgement) and on status changes
    const statusChanged = !before || wasDraft || before.status !== wo.status;
    const textedIn = !before && wo.source === "sms";
    if (statusChanged && !textedIn) {
      for (const c of await tenantRecipients(wo.unitId, wo.reportedByContactId)) {
        await send(
          c.phone,
          tenantStatusText(wo, !before || wasDraft),
          "tenant_status",
          { workOrderId: wo.id, propertyId: wo.propertyId, unitId: wo.unitId, tenantContactId: c.id },
          c.name,
        );
      }
    }
  } catch (e) {
    console.error("[sms] work order notification failed", e);
  }
  return summary;
}

/** Opted-in contacts on the suite's active lease(s), plus whoever texted the request in. */
export async function tenantRecipients(unitId: string | null, reporterId: string | null) {
  const out = new Map<string, { id: string; name: string; phone: string }>();
  if (unitId) {
    const leases = await prisma.lease.findMany({
      where: { unitId },
      select: { startDate: true, endDate: true, contacts: { where: { smsOptIn: true, phone: { not: null } }, select: { id: true, name: true, phone: true } } },
    });
    for (const l of leases) if (leaseState(l) === "active") for (const c of l.contacts) if (isE164(c.phone)) out.set(c.phone, { id: c.id, name: c.name, phone: c.phone });
  }
  if (reporterId) {
    const r = await prisma.tenantContact.findUnique({ where: { id: reporterId }, select: { id: true, name: true, phone: true } });
    if (r && isE164(r.phone) && !out.has(r.phone)) out.set(r.phone, { id: r.id, name: r.name, phone: r.phone });
  }
  return [...out.values()];
}
