import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { OPEN_STATUSES } from "@/lib/work-orders";
import { isHvacClass, isHvacSubtype, HVAC_STATUSES, type HvacClass, type HvacStatus, type HvacSubtype } from "@/lib/hvac";

export type HvacFilters = { propertyId?: string; unitId?: string; equipmentClass?: string; subtype?: string; status?: string; q?: string };

export type HvacRow = {
  id: string;
  tag: string;
  equipmentClass: HvacClass;
  subtype: HvacSubtype;
  status: HvacStatus;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  tonnage: number | null;
  cfm: number | null;
  heatType: string | null;
  refrigerant: string | null;
  location: string | null;
  installDate: Date | null;
  warrantyExpiry: Date | null;
  lastServiceDate: Date | null;
  property: { id: string; name: string };
  suite: { id: string; label: string } | null;
  thumbPhotoId: string | null;
  photoCount: number;
  openWorkOrders: number;
};

const DATA_PLATE = "data plate";

/** Turn the (string) query params of a list page into a Prisma filter; unknown values are ignored. */
export function hvacWhere(organizationId: string, f: HvacFilters): Prisma.HvacUnitWhereInput {
  const q = f.q?.trim();
  return {
    organizationId,
    ...(f.propertyId ? { propertyId: f.propertyId } : {}),
    ...(f.unitId ? (f.unitId === "none" ? { unitId: null } : { unitId: f.unitId }) : {}),
    ...(isHvacClass(f.equipmentClass) ? { equipmentClass: f.equipmentClass } : {}),
    ...(isHvacSubtype(f.subtype) ? { subtype: f.subtype } : {}),
    ...((HVAC_STATUSES as readonly string[]).includes(f.status ?? "") ? { status: f.status as HvacStatus } : {}),
    ...(q
      ? {
          OR: [
            { tag: { contains: q, mode: "insensitive" } },
            { manufacturer: { contains: q, mode: "insensitive" } },
            { model: { contains: q, mode: "insensitive" } },
            { serialNumber: { contains: q, mode: "insensitive" } },
            { location: { contains: q, mode: "insensitive" } },
            { unit: { OR: [{ unitNumber: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] } },
          ],
        }
      : {}),
  };
}

export const suiteLabel = (u: { unitNumber: string; name: string | null }) => `Suite ${u.unitNumber}${u.name ? ` · ${u.name}` : ""}`;

/** Units with a thumbnail (prefers a photo of the unit over its data plate), photo count and open work order count. */
export async function loadHvacRows(where: Prisma.HvacUnitWhereInput): Promise<HvacRow[]> {
  const units = await prisma.hvacUnit.findMany({
    where,
    orderBy: [{ property: { name: "asc" } }, { equipmentClass: "asc" }, { subtype: "asc" }, { tag: "asc" }],
    include: {
      property: { select: { id: true, name: true } },
      unit: { select: { id: true, unitNumber: true, name: true } },
      photos: { select: { id: true, tags: true, takenAt: true }, orderBy: { takenAt: "desc" } },
      photoLinks: { select: { photo: { select: { id: true, tags: true, takenAt: true } } } },
      _count: { select: { workOrders: { where: { status: { in: OPEN_STATUSES } } } } },
    },
  });
  return units.map((u) => {
    const all = [...u.photos, ...u.photoLinks.map((l) => l.photo)].sort((a, b) => b.takenAt.getTime() - a.takenAt.getTime());
    const thumb = all.find((p) => !p.tags.includes(DATA_PLATE)) ?? all[0];
    return {
      id: u.id,
      tag: u.tag,
      equipmentClass: u.equipmentClass,
      subtype: u.subtype,
      status: u.status,
      manufacturer: u.manufacturer,
      model: u.model,
      serialNumber: u.serialNumber,
      tonnage: u.tonnage === null ? null : Number(u.tonnage),
      cfm: u.cfm,
      heatType: u.heatType,
      refrigerant: u.refrigerant,
      location: u.location,
      installDate: u.installDate,
      warrantyExpiry: u.warrantyExpiry,
      lastServiceDate: u.lastServiceDate,
      property: u.property,
      suite: u.unit ? { id: u.unit.id, label: suiteLabel(u.unit) } : null,
      thumbPhotoId: thumb?.id ?? null,
      photoCount: all.length,
      openWorkOrders: u._count.workOrders,
    };
  });
}

/** Suites + next free tag per subtype: everything the add / edit form needs for one property. */
export async function loadHvacFormContext(organizationId: string, propertyId: string) {
  const { nextTag, HVAC_SUBTYPES } = await import("@/lib/hvac");
  const [units, existing] = await Promise.all([
    prisma.unit.findMany({ where: { propertyId, property: { organizationId } }, orderBy: { unitNumber: "asc" }, select: { id: true, unitNumber: true, name: true } }),
    prisma.hvacUnit.findMany({ where: { propertyId }, select: { tag: true } }),
  ]);
  const tags = existing.map((e) => e.tag);
  const suggestedTags = Object.fromEntries(HVAC_SUBTYPES.map((s) => [s, nextTag(s, tags)])) as Partial<Record<HvacSubtype, string>>;
  return { suites: units.map((u) => ({ id: u.id, label: suiteLabel(u) })), suggestedTags };
}
