import type { PrismaClient } from "@prisma/client";
import type { PhotoTarget } from "./service";

export type TargetInput = { propertyId?: string | null; unitId?: string | null; workOrderId?: string | null; checklistItemId?: string | null };

/**
 * Work out (and org-check) where a photo belongs. The most specific id wins and fills in the rest:
 * checklist item -> its checklist's property/unit/work order; work order -> property/unit; unit -> property.
 */
export async function resolvePhotoTarget(db: PrismaClient, organizationId: string, input: TargetInput): Promise<PhotoTarget | { error: string }> {
  const t: PhotoTarget = { organizationId };
  if (input.checklistItemId) {
    const item = await db.checklistItem.findFirst({
      where: { id: input.checklistItemId, checklist: { organizationId } },
      select: { id: true, workOrderId: true, checklist: { select: { propertyId: true, unitId: true, workOrderId: true } } },
    });
    if (!item) return { error: "Checklist item not found" };
    return { ...t, checklistItemId: item.id, propertyId: item.checklist.propertyId, unitId: item.checklist.unitId, workOrderId: item.workOrderId ?? item.checklist.workOrderId };
  }
  if (input.workOrderId) {
    const wo = await db.workOrder.findFirst({ where: { id: input.workOrderId, organizationId }, select: { id: true, propertyId: true, unitId: true } });
    if (!wo) return { error: "Work order not found" };
    return { ...t, workOrderId: wo.id, propertyId: wo.propertyId, unitId: wo.unitId };
  }
  if (input.unitId) {
    const unit = await db.unit.findFirst({ where: { id: input.unitId, property: { organizationId } }, select: { id: true, propertyId: true } });
    if (!unit) return { error: "Unit not found" };
    return { ...t, unitId: unit.id, propertyId: unit.propertyId };
  }
  if (input.propertyId) {
    const p = await db.property.findFirst({ where: { id: input.propertyId, organizationId }, select: { id: true } });
    if (!p) return { error: "Property not found" };
    return { ...t, propertyId: p.id };
  }
  return { error: "Say what the photo is attached to (property, unit, work order or checklist item)" };
}
