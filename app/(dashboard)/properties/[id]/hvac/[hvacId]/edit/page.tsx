import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { loadHvacFormContext } from "@/lib/hvac-queries";
import HvacUnitForm, { type HvacDefaults } from "@/components/hvac/HvacUnitForm";
import { PageHeader } from "@/components/ui";
import { updateHvacUnit } from "../../../../../hvac/actions";

const d = (v: Date | null) => (v ? v.toISOString().slice(0, 10) : null);

export default async function EditHvacPage({ params }: { params: Promise<{ id: string; hvacId: string }> }) {
  const { id, hvacId } = await params;
  const org = await getOrganization();
  const u = await prisma.hvacUnit.findFirst({ where: { id: hvacId, propertyId: id, organizationId: org.id }, include: { property: { select: { name: true } } } });
  if (!u) notFound();
  const ctx = await loadHvacFormContext(org.id, id);
  const defaults: HvacDefaults = {
    tag: u.tag, equipmentClass: u.equipmentClass, subtype: u.subtype, unitId: u.unitId, manufacturer: u.manufacturer, model: u.model, serialNumber: u.serialNumber,
    tonnage: u.tonnage === null ? null : String(Number(u.tonnage)), cfm: u.cfm === null ? null : String(u.cfm), heatType: u.heatType, refrigerant: u.refrigerant,
    installDate: d(u.installDate), warrantyExpiry: d(u.warrantyExpiry), lastServiceDate: d(u.lastServiceDate), location: u.location, status: u.status, notes: u.notes,
  };
  return (
    <div>
      <PageHeader title={`Edit ${u.tag}`} sub={u.property.name} />
      <HvacUnitForm action={updateHvacUnit.bind(null, id, hvacId)} suites={ctx.suites} suggestedTags={ctx.suggestedTags} defaults={defaults} cancelHref={`/properties/${id}/hvac/${hvacId}`} submitLabel="Save changes" />
    </div>
  );
}
