import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { loadWorkOrderFormOptions } from "@/lib/work-order-options";
import { workOrderFromItem } from "@/lib/checklists";
import WorkOrderForm, { type WorkOrderDefaults } from "@/components/work-orders/WorkOrderForm";
import { PageHeader } from "@/components/ui";
import { createWorkOrder } from "../actions";

export default async function NewWorkOrderPage({ searchParams }: { searchParams: Promise<{ propertyId?: string; unitId?: string; hvacUnitId?: string; checklistItemId?: string }> }) {
  const sp = await searchParams;
  const org = await getOrganization();
  const opts = await loadWorkOrderFormOptions(org.id);
  let defaults: WorkOrderDefaults = {};
  let hidden: Record<string, string> | undefined;
  let banner: React.ReactNode;
  let cancelHref = "/work-orders";

  // Prefill from a failed checklist item: property, unit, title/description from the item, and the pin from its first geotagged photo.
  if (sp.checklistItemId) {
    const item = await prisma.checklistItem.findFirst({
      where: { id: sp.checklistItemId, workOrderId: null, checklist: { organizationId: org.id } },
      include: { checklist: { select: { id: true, name: true, propertyId: true, unitId: true, property: { select: { name: true } }, unit: { select: { unitNumber: true } } } } },
    });
    if (item && item.checklist.propertyId) {
      const w = workOrderFromItem(
        { description: item.description, itemType: item.itemType, notes: item.notes, numberValue: item.numberValue === null ? null : Number(item.numberValue), numberUnit: item.numberUnit, numberMin: item.numberMin === null ? null : Number(item.numberMin), numberMax: item.numberMax === null ? null : Number(item.numberMax) },
        item.checklist.name,
        { property: item.checklist.property?.name ?? "the property", unit: item.checklist.unit ? `Suite ${item.checklist.unit.unitNumber}` : null },
      );
      const geo = await prisma.$queryRaw<{ lat: number; lng: number }[]>`
        SELECT ST_Y(geotag::geometry) AS lat, ST_X(geotag::geometry) AS lng FROM "Photo"
        WHERE "checklistItemId" = ${item.id} AND geotag IS NOT NULL ORDER BY "takenAt" LIMIT 1`;
      defaults = {
        propertyId: item.checklist.propertyId,
        unitId: item.checklist.unitId,
        title: w.title,
        description: w.description,
        category: w.category,
        priority: "MEDIUM",
        lat: geo[0]?.lat ?? null,
        lng: geo[0]?.lng ?? null,
      };
      hidden = { checklistItemId: item.id };
      cancelHref = `/checklists/${item.checklist.id}`;
      banner = (
        <div className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900" data-testid="prefill-banner">
          Prefilled from a failed item in <Link href={cancelHref} className="font-medium underline">{item.checklist.name}</Link>. Its photos will be attached to the work order as &ldquo;before&rdquo; photos.
          {geo[0] && " The pin was taken from the photo's GPS location."}
        </div>
      );
    }
  }
  // Prefill from an HVAC unit ("New work order" on its detail page): property, suite, category and the equipment itself.
  if (!defaults.propertyId && sp.hvacUnitId) {
    const h = await prisma.hvacUnit.findFirst({ where: { id: sp.hvacUnitId, organizationId: org.id }, select: { id: true, tag: true, propertyId: true, unitId: true, equipmentClass: true } });
    if (h) {
      defaults = { propertyId: h.propertyId, unitId: h.unitId, hvacUnitId: h.id, category: h.equipmentClass === "HOOD" ? "Kitchen Exhaust / Hood" : "HVAC" };
      cancelHref = `/properties/${h.propertyId}/hvac/${h.id}`;
      banner = (
        <div className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900" data-testid="prefill-banner">
          Work order for HVAC unit <Link href={cancelHref} className="font-medium underline">{h.tag}</Link>.
        </div>
      );
    }
  }
  if (!defaults.propertyId) {
    defaults = { ...defaults, propertyId: opts.properties.some((p) => p.id === sp.propertyId) ? sp.propertyId : undefined, unitId: sp.unitId };
    cancelHref = defaults.propertyId ? `/properties/${defaults.propertyId}` : "/work-orders";
  }
  return (
    <div>
      <PageHeader title="New work order" />
      <WorkOrderForm action={createWorkOrder} cancelHref={cancelHref} submitLabel="Create work order" defaults={defaults} hidden={hidden} banner={banner} {...opts} />
    </div>
  );
}
