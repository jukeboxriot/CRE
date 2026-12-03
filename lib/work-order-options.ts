import { prisma } from "@/lib/prisma";
import { getPropertyLocations } from "@/lib/location";
import { SUBTYPE_LABEL } from "@/lib/hvac";
import type { PropertyOption } from "@/components/work-orders/LocationFields";

/** Everything the work order form needs, org-scoped. */
export async function loadWorkOrderFormOptions(organizationId: string) {
  const [props, locations, vendors, users] = await Promise.all([
    prisma.property.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, hvacUnits: { orderBy: [{ equipmentClass: "asc" }, { tag: "asc" }], where: { status: { not: "REMOVED" } }, select: { id: true, tag: true, subtype: true, unit: { select: { unitNumber: true } } } }, units: { orderBy: { unitNumber: "asc" }, select: { id: true, unitNumber: true, name: true } } },
    }),
    getPropertyLocations(organizationId),
    prisma.vendor.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true, specialties: true } }),
    prisma.user.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
  ]);
  const properties: PropertyOption[] = props.map((p) => ({
    id: p.id,
    name: p.name,
    lat: locations.get(p.id)?.lat ?? null,
    lng: locations.get(p.id)?.lng ?? null,
    units: p.units.map((u) => ({ id: u.id, label: `Suite ${u.unitNumber}${u.name ? ` · ${u.name}` : ""}` })),
    hvac: p.hvacUnits.map((h) => ({ id: h.id, label: `${h.tag} · ${SUBTYPE_LABEL[h.subtype]} · ${h.unit ? `Suite ${h.unit.unitNumber}` : "Common area"}` })),
  }));
  return {
    properties,
    vendors: vendors.map((v) => ({ id: v.id, name: v.name, trades: v.specialties })),
    users: users.map((u) => ({ id: u.id, name: u.name ?? u.email })),
  };
}
