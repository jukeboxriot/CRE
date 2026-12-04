"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { ZodTypeAny, z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getOrganization } from "@/lib/org";
import { setWorkOrderPin } from "@/lib/location";
import { bidSchema, noteSchema, workOrderSchema } from "@/lib/validation";
import { STATUS_LABEL, TRANSITIONS, type WoStatus } from "@/lib/work-orders";
import { getStorage } from "@/lib/storage";
import { cleanupWorkOrderPhotos, linkItemPhotosToWorkOrder } from "@/lib/photos/ownership";
import type { FormState } from "@/components/form";
import { notifyWorkOrder, snapshotOf } from "@/lib/sms/notify";

function raw(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$ACTION")) out[k] = v;
  return out;
}

function parse<S extends ZodTypeAny>(schema: S, fd: FormData): { data: z.infer<S> } | { state: FormState } {
  const values = raw(fd);
  const r = schema.safeParse(values);
  if (r.success) return { data: r.data };
  return { state: { error: "Please fix the highlighted fields.", fieldErrors: r.error.flatten().fieldErrors as Record<string, string[]>, values } };
}

const refresh = () => revalidatePath("/", "layout");

async function ownedWorkOrder(id: string) {
  const org = await getOrganization();
  return prisma.workOrder.findFirst({ where: { id, organizationId: org.id } });
}

/** Check that the referenced property/unit/vendor/assignee belong to this organization. */
async function checkRefs(d: z.infer<typeof workOrderSchema>, values: Record<string, string>): Promise<FormState | null> {
  const org = await getOrganization();
  const fieldErrors: Record<string, string[]> = {};
  const property = await prisma.property.findFirst({ where: { id: d.propertyId, organizationId: org.id }, select: { id: true } });
  if (!property) fieldErrors.propertyId = ["Choose a property"];
  if (property && d.unitId) {
    const unit = await prisma.unit.findFirst({ where: { id: d.unitId, propertyId: property.id }, select: { id: true } });
    if (!unit) fieldErrors.unitId = ["That unit isn't part of the selected property"];
  }
  if (property && d.hvacUnitId && !(await prisma.hvacUnit.findFirst({ where: { id: d.hvacUnitId, propertyId: property.id, organizationId: org.id }, select: { id: true } }))) {
    fieldErrors.hvacUnitId = ["That equipment isn't part of the selected property"];
  }
  if (d.vendorId && !(await prisma.vendor.findFirst({ where: { id: d.vendorId, organizationId: org.id }, select: { id: true } }))) {
    fieldErrors.vendorId = ["Vendor not found"];
  }
  if (d.assignedToId && !(await prisma.user.findFirst({ where: { id: d.assignedToId, organizationId: org.id }, select: { id: true } }))) {
    fieldErrors.assignedToId = ["User not found"];
  }
  return Object.keys(fieldErrors).length ? { error: "Please fix the highlighted fields.", fieldErrors, values } : null;
}

// ------------------------------------------------------------ create / edit / delete
export async function createWorkOrder(_prev: FormState, fd: FormData): Promise<FormState> {
  const p = parse(workOrderSchema, fd);
  if ("state" in p) return p.state;
  const refErr = await checkRefs(p.data, raw(fd));
  if (refErr) return refErr;
  const org = await getOrganization();
  const user = await getCurrentUser();
  const { lat, lng, ...d } = p.data;
  const wo = await prisma.workOrder.create({
    data: { ...d, organizationId: org.id, createdById: user.id },
    select: { id: true },
  });
  if (lat !== undefined && lng !== undefined) await setWorkOrderPin(wo.id, { lat, lng });
  await prisma.workOrderEvent.create({
    data: { workOrderId: wo.id, type: "CREATED", toStatus: d.status, message: "Work order created", createdById: user.id },
  });
  const itemId = raw(fd).checklistItemId;
  if (itemId) await linkChecklistItem(wo.id, itemId, org.id, user.id);
  await notifyWorkOrder(wo.id, null, { userId: user.id });
  refresh();
  redirect(`/work-orders/${wo.id}`);
}

/** A work order created from a failed checklist item: link it back and link the item's photos as "before" photos (no copy, no move). */
async function linkChecklistItem(workOrderId: string, itemId: string, organizationId: string, userId: string) {
  const item = await prisma.checklistItem.findFirst({
    where: { id: itemId, workOrderId: null, checklist: { organizationId } },
    select: { id: true, description: true, checklist: { select: { id: true, name: true } } },
  });
  if (!item) return;
  // The item's photos are LINKED as "before" photos; they stay owned by the checklist item.
  await linkItemPhotosToWorkOrder(prisma, item.id, workOrderId, "BEFORE");
  await prisma.$transaction([
    prisma.checklistItem.update({ where: { id: item.id }, data: { workOrderId } }),
    prisma.workOrderEvent.create({
      data: { workOrderId, type: "NOTE", message: `Created from checklist "${item.checklist.name}", item: ${item.description}`, createdById: userId },
    }),
  ]);
}

export async function updateWorkOrder(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const existing = await ownedWorkOrder(id);
  if (!existing) return { error: "Work order not found." };
  const p = parse(workOrderSchema, fd);
  if ("state" in p) return p.state;
  const refErr = await checkRefs(p.data, raw(fd));
  if (refErr) return refErr;
  const user = await getCurrentUser();
  const { lat, lng, ...d } = p.data;
  await prisma.workOrder.update({
    where: { id },
    // Optional fields are written as null when blank so clearing them in the form sticks.
    data: {
      propertyId: d.propertyId,
      unitId: d.unitId ?? null,
      hvacUnitId: d.hvacUnitId ?? null,
      title: d.title,
      description: d.description ?? null,
      category: d.category ?? null,
      status: d.status,
      priority: d.priority,
      vendorId: d.vendorId ?? null,
      assignedToId: d.assignedToId ?? null,
      nteAmount: d.nteAmount ?? null,
      dueDate: d.dueDate ?? null,
      scheduledDate: d.scheduledDate ?? null,
      vendorResponseDeadline: d.vendorResponseDeadline ?? null,
      locationDescription: d.locationDescription ?? null,
    },
  });
  await setWorkOrderPin(id, lat !== undefined && lng !== undefined ? { lat, lng } : null);
  if (existing.propertyId !== d.propertyId) {
    // Moved to another property: linked photos from the old property no longer apply; photos uploaded to this work order follow it.
    await prisma.workOrderPhoto.deleteMany({ where: { workOrderId: id, photo: { propertyId: { not: d.propertyId } } } });
    await prisma.photo.updateMany({ where: { workOrderId: id }, data: { propertyId: d.propertyId, unitId: d.unitId ?? null } });
  }
  if (existing.status !== d.status) {
    await prisma.workOrderEvent.create({
      data: {
        workOrderId: id,
        type: "STATUS_CHANGE",
        fromStatus: existing.status,
        toStatus: d.status,
        message: `Status changed from ${STATUS_LABEL[existing.status]} to ${STATUS_LABEL[d.status]} (edited)`,
        createdById: user.id,
      },
    });
  }
  await prisma.workOrderEvent.create({
    data: { workOrderId: id, type: "UPDATED", message: "Details edited", createdById: user.id },
  });
  await notifyWorkOrder(id, snapshotOf(existing), { userId: user.id });
  refresh();
  redirect(`/work-orders/${id}`);
}

export async function deleteWorkOrder(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await ownedWorkOrder(id))) return { error: "Work order not found." };
  // Photos linked from a property / unit / checklist item only lose their link; photos uploaded straight to this
  // work order are deleted (files too) unless another work order still links them.
  await cleanupWorkOrderPhotos({ db: prisma, storage: getStorage() }, id);
  await prisma.$transaction([
    prisma.workOrderEvent.deleteMany({ where: { workOrderId: id } }),
    prisma.bid.deleteMany({ where: { workOrderId: id } }),
    prisma.workOrder.delete({ where: { id } }),
  ]);
  refresh();
  redirect("/work-orders");
}

// ------------------------------------------------------------------ status workflow
export async function changeStatus(id: string, to: WoStatus, _prev: FormState, _fd: FormData): Promise<FormState> {
  const wo = await ownedWorkOrder(id);
  if (!wo) return { error: "Work order not found." };
  if (!TRANSITIONS[wo.status].includes(to)) {
    return { error: `Can't move from ${STATUS_LABEL[wo.status]} to ${STATUS_LABEL[to]}.` };
  }
  const user = await getCurrentUser();
  await prisma.$transaction([
    prisma.workOrder.update({ where: { id }, data: { status: to } }),
    prisma.workOrderEvent.create({
      data: {
        workOrderId: id,
        type: "STATUS_CHANGE",
        fromStatus: wo.status,
        toStatus: to,
        message: `Status changed from ${STATUS_LABEL[wo.status]} to ${STATUS_LABEL[to]}`,
        createdById: user.id,
      },
    }),
  ]);
  await notifyWorkOrder(id, snapshotOf(wo), { userId: user.id });
  refresh();
  return undefined;
}

// ------------------------------------------------------------------------- notes
export async function addNote(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const wo = await ownedWorkOrder(id);
  if (!wo) return { error: "Work order not found." };
  const p = parse(noteSchema, fd);
  if ("state" in p) return p.state;
  const user = await getCurrentUser();
  await prisma.workOrderEvent.create({ data: { workOrderId: id, type: "NOTE", message: p.data.message, createdById: user.id } });
  // Notes are internal unless the manager ticks "Also text the vendor".
  if (raw(fd).textVendor === "on") await notifyWorkOrder(id, snapshotOf(wo), { userId: user.id, note: p.data.message, noteToVendor: true });
  refresh();
  return undefined;
}

// -------------------------------------------------------------------------- bids
export async function addBid(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const wo = await ownedWorkOrder(id);
  if (!wo) return { error: "Work order not found." };
  const p = parse(bidSchema, fd);
  if ("state" in p) return p.state;
  const org = await getOrganization();
  const vendor = await prisma.vendor.findFirst({ where: { id: p.data.vendorId, organizationId: org.id } });
  if (!vendor) return { error: "Please fix the highlighted fields.", fieldErrors: { vendorId: ["Vendor not found"] }, values: raw(fd) };
  const user = await getCurrentUser();
  const submitted = p.data.amount !== undefined;
  await prisma.$transaction([
    prisma.bid.create({
      data: {
        workOrderId: id,
        vendorId: vendor.id,
        amount: p.data.amount ?? null,
        notes: p.data.notes ?? null,
        // With an amount it's a submitted bid; without one it's a bid request awaiting the vendor.
        status: submitted ? "submitted" : "requested",
        submittedAt: submitted ? new Date() : null,
      },
    }),
    prisma.workOrderEvent.create({
      data: {
        workOrderId: id,
        type: "BID_ADDED",
        message: submitted ? `Bid from ${vendor.name}: $${p.data.amount!.toLocaleString("en-US")}` : `Bid requested from ${vendor.name}`,
        createdById: user.id,
      },
    }),
  ]);
  refresh();
  return undefined;
}

async function ownedBid(workOrderId: string, bidId: string) {
  return prisma.bid.findFirst({ where: { id: bidId, workOrderId }, include: { vendor: true } });
}

/**
 * Accepting a bid: marks it accepted (other open bids rejected), assigns the vendor to the work
 * order and sets the NTE amount to the bid amount. If the work order hasn't started yet it moves
 * to "Pending vendor".
 */
export async function acceptBid(workOrderId: string, bidId: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  const wo = await ownedWorkOrder(workOrderId);
  if (!wo) return { error: "Work order not found." };
  const bid = await ownedBid(workOrderId, bidId);
  if (!bid) return { error: "Bid not found." };
  if (bid.amount == null) return { error: "This bid has no amount yet; the vendor must submit one first." };
  if (bid.status === "accepted") return { error: "This bid is already accepted." };
  const user = await getCurrentUser();
  const advance = (["DRAFT", "OPEN", "BID_REQUESTED"] as WoStatus[]).includes(wo.status);
  await prisma.$transaction([
    prisma.bid.updateMany({ where: { workOrderId, id: { not: bidId }, status: { in: ["requested", "submitted", "accepted"] } }, data: { status: "rejected" } }),
    prisma.bid.update({ where: { id: bidId }, data: { status: "accepted" } }),
    prisma.workOrder.update({
      where: { id: workOrderId },
      data: { vendorId: bid.vendorId, nteAmount: bid.amount, ...(advance ? { status: "PENDING_VENDOR" as const } : {}) },
    }),
    prisma.workOrderEvent.create({
      data: {
        workOrderId,
        type: "BID_ACCEPTED",
        message: `Accepted ${bid.vendor.name}'s bid of $${Number(bid.amount).toLocaleString("en-US")}; vendor assigned, NTE set`,
        createdById: user.id,
      },
    }),
    ...(advance
      ? [
          prisma.workOrderEvent.create({
            data: {
              workOrderId,
              type: "STATUS_CHANGE" as const,
              fromStatus: wo.status,
              toStatus: "PENDING_VENDOR" as const,
              message: `Status changed from ${STATUS_LABEL[wo.status]} to ${STATUS_LABEL.PENDING_VENDOR}`,
              createdById: user.id,
            },
          }),
        ]
      : []),
  ]);
  await notifyWorkOrder(workOrderId, snapshotOf(wo), { userId: user.id });
  refresh();
  return undefined;
}

export async function rejectBid(workOrderId: string, bidId: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await ownedWorkOrder(workOrderId))) return { error: "Work order not found." };
  const bid = await ownedBid(workOrderId, bidId);
  if (!bid) return { error: "Bid not found." };
  if (bid.status === "accepted") return { error: "Can't reject the accepted bid." };
  const user = await getCurrentUser();
  await prisma.$transaction([
    prisma.bid.update({ where: { id: bidId }, data: { status: "rejected" } }),
    prisma.workOrderEvent.create({
      data: { workOrderId, type: "BID_REJECTED", message: `Rejected ${bid.vendor.name}'s bid`, createdById: user.id },
    }),
  ]);
  refresh();
  return undefined;
}
