import type { Prisma } from "@prisma/client";
import { isFailed, progress, type ItemState } from "@/lib/checklists";
import { prisma } from "@/lib/prisma";

/** Include for lists: just what's needed to compute progress. */
export const runItemsInclude = {
  items: {
    select: {
      itemType: true,
      requiresPhoto: true,
      status: true,
      textValue: true,
      numberValue: true,
      numberMin: true,
      numberMax: true,
      workOrderId: true,
      _count: { select: { photos: true } },
    },
  },
} satisfies Prisma.ChecklistInclude;

type RunItem = Prisma.ChecklistGetPayload<{ include: typeof runItemsInclude }>["items"][number];

export const itemState = (i: RunItem): ItemState => ({
  itemType: i.itemType,
  requiresPhoto: i.requiresPhoto,
  status: i.status,
  textValue: i.textValue,
  numberValue: i.numberValue === null ? null : Number(i.numberValue),
  numberMin: i.numberMin === null ? null : Number(i.numberMin),
  numberMax: i.numberMax === null ? null : Number(i.numberMax),
  photoCount: i._count.photos,
});

export const runProgress = (items: RunItem[]) => progress(items.map(itemState));

/** Failed items (fail / out of range) that nobody has raised a work order for yet. */
export const openFindings = (items: RunItem[]) => items.filter((i) => isFailed(itemState(i)) && !i.workOrderId).length;

/** Dashboard numbers + the latest runs. Everything is org-scoped. */
export async function loadChecklistStats(organizationId: string, propertyId?: string) {
  const runs = await prisma.checklist.findMany({
    where: { organizationId, ...(propertyId ? { propertyId } : {}) },
    orderBy: { createdAt: "desc" },
    include: { ...runItemsInclude, property: { select: { id: true, name: true } }, unit: { select: { unitNumber: true } } },
  });
  const since = Date.now() - 30 * 86_400_000;
  const withProgress = runs.map((r) => ({ run: r, p: runProgress(r.items), findings: openFindings(r.items) }));
  return {
    inProgress: runs.filter((r) => !r.completedAt).length,
    completed30: runs.filter((r) => r.completedAt && r.completedAt.getTime() >= since).length,
    openFindings: withProgress.reduce((n, x) => n + x.findings, 0),
    recent: withProgress.slice(0, 6),
  };
}
