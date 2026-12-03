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
};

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
      checklistItem: { select: { description: true, checklist: { select: { id: true, name: true } } } },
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
    };
  });
}

