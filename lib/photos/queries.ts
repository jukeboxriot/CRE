import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type PhotoView = {
  id: string;
  caption: string | null;
  tags: string[];
  stage: "BEFORE" | "DURING" | "AFTER" | null;
  takenAt: string;
  width: number | null;
  height: number | null;
  lat: number | null;
  lng: number | null;
  originalName: string | null;
  /** Where it's attached, e.g. "Work order: Roof leak" */
  label: string;
  href: string | null;
  checklistItemId: string | null;
  /** Work orders / HVAC units that show this photo via a link (so deleting the photo would remove it from them too). */
  usedOn: UsedOn[];
  /** Only in a work order or HVAC unit gallery: how this photo got there. */
  onParent?: {
    kind: "workOrder" | "hvac";
    parentId: string;
    /** "linked": owned by a property/suite/checklist item and shown here by reference. "owned": uploaded straight to this parent. */
    mode: "linked" | "owned";
    /** The photo's own caption (a linked photo's caption here is an override of it). */
    baseCaption: string | null;
    /** Other places linking the photo (relevant to "owned" photos). */
    usedElsewhere: number;
  };
};

export type UsedOn = { kind: "workOrder" | "hvac"; id: string; title: string; href: string };

/** Photos matching `where` (already org-scoped by the caller), oldest first, with context labels and EXIF GPS. */
export async function loadPhotoViews(where: Prisma.PhotoWhereInput, opts: { take?: number; newestFirst?: boolean } = {}): Promise<PhotoView[]> {
  const rows = await prisma.photo.findMany({
    where,
    orderBy: [{ takenAt: opts.newestFirst ? "desc" : "asc" }, { createdAt: "asc" }],
    take: opts.take,
    select: {
      id: true,
      caption: true,
      tags: true,
      stage: true,
      takenAt: true,
      width: true,
      height: true,
      originalName: true,
      checklistItemId: true,
      unit: { select: { unitNumber: true } },
      workOrder: { select: { id: true, title: true } },
      hvacUnit: { select: { id: true, tag: true, propertyId: true } },
      checklistItem: { select: { description: true, checklist: { select: { id: true, name: true } } } },
      workOrderLinks: { select: { workOrder: { select: { id: true, title: true } } } },
      hvacLinks: { select: { hvacUnit: { select: { id: true, tag: true, propertyId: true } } } },
    },
  });
  if (!rows.length) return [];
  const geo = await prisma.$queryRaw<{ id: string; lat: number; lng: number }[]>`
    SELECT id, ST_Y(geotag::geometry) AS lat, ST_X(geotag::geometry) AS lng
    FROM "Photo" WHERE geotag IS NOT NULL AND id IN (${Prisma.join(rows.map((r) => r.id))})`;
  const g = new Map(geo.map((r) => [r.id, r]));
  return rows.map((r) => {
    let label = r.unit ? `Suite ${r.unit.unitNumber}` : "Property";
    let href: string | null = null;
    if (r.checklistItem) {
      label = `Checklist: ${r.checklistItem.checklist.name} — ${r.checklistItem.description}`;
      href = `/checklists/${r.checklistItem.checklist.id}`;
    } else if (r.hvacUnit) {
      label = `HVAC unit: ${r.hvacUnit.tag}`;
      href = `/properties/${r.hvacUnit.propertyId}/hvac/${r.hvacUnit.id}`;
    } else if (r.workOrder) {
      label = `Work order: ${r.workOrder.title}`;
      href = `/work-orders/${r.workOrder.id}`;
    }
    return {
      id: r.id,
      caption: r.caption,
      tags: r.tags,
      stage: r.stage,
      takenAt: r.takenAt.toISOString(),
      width: r.width,
      height: r.height,
      lat: g.get(r.id)?.lat ?? null,
      lng: g.get(r.id)?.lng ?? null,
      originalName: r.originalName,
      label,
      href,
      checklistItemId: r.checklistItemId,
      usedOn: [
        ...r.workOrderLinks.map((l): UsedOn => ({ kind: "workOrder", id: l.workOrder.id, title: l.workOrder.title, href: `/work-orders/${l.workOrder.id}` })),
        ...r.hvacLinks.map((l): UsedOn => ({ kind: "hvac", id: l.hvacUnit.id, title: `HVAC ${l.hvacUnit.tag}`, href: `/properties/${l.hvacUnit.propertyId}/hvac/${l.hvacUnit.id}` })),
      ],
    };
  });
}


/**
 * Everything shown in a work order's gallery: photos uploaded to it (owned) plus photos linked from elsewhere.
 * For linked photos the stage and caption are the link's (per work order), falling back to the photo's own caption.
 */
export async function loadWorkOrderPhotoViews(organizationId: string, workOrderId: string): Promise<PhotoView[]> {
  const [views, links] = await Promise.all([
    loadPhotoViews({ organizationId, OR: [{ workOrderId }, { workOrderLinks: { some: { workOrderId } } }] }),
    prisma.workOrderPhoto.findMany({ where: { workOrderId }, select: { photoId: true, stage: true, caption: true } }),
  ]);
  const byPhoto = new Map(links.map((l) => [l.photoId, l]));
  return views.map((v) => {
    const link = byPhoto.get(v.id);
    const others = v.usedOn.filter((w) => !(w.kind === "workOrder" && w.id === workOrderId));
    const base = { kind: "workOrder" as const, parentId: workOrderId, baseCaption: v.caption, usedElsewhere: others.length };
    if (!link) return { ...v, usedOn: others, onParent: { ...base, mode: "owned" as const } };
    return { ...v, caption: link.caption ?? v.caption, stage: link.stage, usedOn: others, onParent: { ...base, mode: "linked" as const } };
  });
}

/** Everything in an HVAC unit's gallery: photos uploaded to it plus linked property / suite photos (caption override per link). */
export async function loadHvacPhotoViews(organizationId: string, hvacUnitId: string): Promise<PhotoView[]> {
  const [views, links] = await Promise.all([
    loadPhotoViews({ organizationId, OR: [{ hvacUnitId }, { hvacLinks: { some: { hvacUnitId } } }] }, { newestFirst: true }),
    prisma.hvacUnitPhoto.findMany({ where: { hvacUnitId }, select: { photoId: true, caption: true } }),
  ]);
  const byPhoto = new Map(links.map((l) => [l.photoId, l]));
  return views.map((v) => {
    const link = byPhoto.get(v.id);
    const others = v.usedOn.filter((w) => !(w.kind === "hvac" && w.id === hvacUnitId));
    const base = { kind: "hvac" as const, parentId: hvacUnitId, baseCaption: v.caption, usedElsewhere: others.length };
    if (!link) return { ...v, usedOn: others, onParent: { ...base, mode: "owned" as const } };
    return { ...v, caption: link.caption ?? v.caption, usedOn: others, onParent: { ...base, mode: "linked" as const } };
  });
}
