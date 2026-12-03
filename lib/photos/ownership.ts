import type { PhotoStage, Prisma, PrismaClient } from "@prisma/client";
import type { StorageAdapter } from "@/lib/storage/types";

/**
 * Photo ownership rules.
 *
 *  - A photo is OWNED by exactly one thing: the property / unit it was uploaded to, the checklist item it was
 *    taken for, or the work order it was uploaded to directly (Photo.workOrderId).
 *  - A work order can also LINK existing photos (WorkOrderPhoto) without copying or moving them.
 *  - Deleting a work order removes its links and deletes only the photos IT owns, and only when no other work
 *    order still links them. A photo that is still linked elsewhere is kept and released to its property/unit.
 *  - Linked photos are never touched: neither the row nor the files.
 */

export type PhotoDb = Pick<PrismaClient, "photo" | "workOrderPhoto" | "workOrder">;
export type PhotoDeps = { db: PhotoDb; storage: StorageAdapter };

/** Split owned photos into those that can be deleted and those that must be kept (still linked by a work order). */
export function partitionOwnedPhotos(photos: { id: string; linkCount: number }[]): { remove: string[]; keep: string[] } {
  const remove: string[] = [];
  const keep: string[] = [];
  for (const p of photos) (p.linkCount > 0 ? keep : remove).push(p.id);
  return { remove, keep };
}

type FileKeys = { id: string; storageKey: string; displayKey: string | null; thumbKey: string | null };

async function destroy({ db, storage }: PhotoDeps, photos: FileKeys[]) {
  for (const p of photos) {
    await Promise.allSettled([p.storageKey, p.displayKey, p.thumbKey].filter((k): k is string => !!k).map((k) => storage.delete(k)));
  }
  if (photos.length) await db.photo.deleteMany({ where: { id: { in: photos.map((p) => p.id) } } });
}

const KEYS = { id: true, storageKey: true, displayKey: true, thumbKey: true } as const;

export type CleanupResult = { deleted: number; kept: number };

/**
 * The owner of `ownedWhere` is going away. Delete the photos it owns unless a work order still links them;
 * those are kept and `release` is applied so they no longer point at the departing owner.
 */
async function cleanupOwned(deps: PhotoDeps, ownedWhere: Prisma.PhotoWhereInput, release: Prisma.PhotoUpdateManyMutationInput & Prisma.PhotoUncheckedUpdateManyInput): Promise<CleanupResult> {
  const owned = await deps.db.photo.findMany({ where: ownedWhere, select: { ...KEYS, _count: { select: { workOrderLinks: true } } } });
  const { remove, keep } = partitionOwnedPhotos(owned.map((p) => ({ id: p.id, linkCount: p._count.workOrderLinks })));
  if (keep.length) await deps.db.photo.updateMany({ where: { id: { in: keep } }, data: release });
  await destroy(deps, owned.filter((p) => remove.includes(p.id)));
  return { deleted: remove.length, kept: keep.length };
}

export type WorkOrderPhotoCleanup = CleanupResult & { linksRemoved: number };

/** Call before deleting a work order. Links go; photos uploaded to it go unless another work order links them. */
export async function cleanupWorkOrderPhotos(deps: PhotoDeps, workOrderId: string): Promise<WorkOrderPhotoCleanup> {
  const { count } = await deps.db.workOrderPhoto.deleteMany({ where: { workOrderId } });
  const r = await cleanupOwned(deps, { workOrderId }, { workOrderId: null });
  return { ...r, linksRemoved: count };
}

/** Call before deleting checklist items: same rule for photos taken for them. */
export async function cleanupChecklistItemPhotos(deps: PhotoDeps, checklistItemIds: string[]): Promise<CleanupResult> {
  if (!checklistItemIds.length) return { deleted: 0, kept: 0 };
  return cleanupOwned(deps, { checklistItemId: { in: checklistItemIds } }, { checklistItemId: null });
}

export type RemoveResult = "unlinked" | "deleted" | "released";

/**
 * "Remove from work order" on a gallery photo.
 *  linked photo            -> only the link is removed
 *  photo owned by this WO  -> deleted (files too), unless another WO links it, in which case it is released to its property/unit
 */
export async function removePhotoFromWorkOrder(deps: PhotoDeps, organizationId: string, workOrderId: string, photoId: string): Promise<RemoveResult | null> {
  const link = await deps.db.workOrderPhoto.findFirst({ where: { workOrderId, photoId, workOrder: { organizationId } }, select: { id: true } });
  if (link) {
    await deps.db.workOrderPhoto.deleteMany({ where: { id: link.id } });
    return "unlinked";
  }
  const owned = await deps.db.photo.findFirst({ where: { id: photoId, workOrderId, organizationId }, select: { ...KEYS, _count: { select: { workOrderLinks: true } } } });
  if (!owned) return null;
  if (owned._count.workOrderLinks > 0) {
    await deps.db.photo.updateMany({ where: { id: photoId }, data: { workOrderId: null } });
    return "released";
  }
  await destroy(deps, [owned]);
  return "deleted";
}

export type LinkResult = { linked: number; skipped: number };

/**
 * Link existing photos to a work order. Only photos of the work order's own property (or its units) that are not
 * owned by a work order are eligible; already-linked photos are skipped. Nothing is copied or moved.
 */
export async function linkPhotosToWorkOrder(
  db: PhotoDb,
  args: { organizationId: string; workOrderId: string; photoIds: string[]; stage?: PhotoStage | null; caption?: string | null },
): Promise<LinkResult | { error: string }> {
  const wo = await db.workOrder.findFirst({ where: { id: args.workOrderId, organizationId: args.organizationId }, select: { id: true, propertyId: true } });
  if (!wo) return { error: "Work order not found" };
  const ids = [...new Set(args.photoIds)];
  if (!ids.length) return { error: "Pick at least one photo" };
  const eligible = await db.photo.findMany({
    where: { id: { in: ids }, organizationId: args.organizationId, propertyId: wo.propertyId, workOrderId: null },
    select: { id: true },
  });
  const existing = await db.workOrderPhoto.findMany({ where: { workOrderId: wo.id, photoId: { in: eligible.map((p) => p.id) } }, select: { photoId: true } });
  const have = new Set(existing.map((e) => e.photoId));
  const fresh = eligible.filter((p) => !have.has(p.id));
  if (fresh.length) {
    await db.workOrderPhoto.createMany({
      data: fresh.map((p) => ({ workOrderId: wo.id, photoId: p.id, stage: args.stage ?? null, caption: args.caption?.trim() || null })),
      skipDuplicates: true,
    });
  }
  return { linked: fresh.length, skipped: ids.length - fresh.length };
}

/** Link every photo of a checklist item to the work order raised from it, as "before" photos. */
export async function linkItemPhotosToWorkOrder(db: PhotoDb, checklistItemId: string, workOrderId: string, stage: PhotoStage = "BEFORE") {
  const photos = await db.photo.findMany({ where: { checklistItemId }, select: { id: true } });
  if (!photos.length) return 0;
  const r = await db.workOrderPhoto.createMany({ data: photos.map((p) => ({ workOrderId, photoId: p.id, stage })), skipDuplicates: true });
  return r.count;
}

/** A photo was just uploaded to a checklist item: if a work order was raised from that item (or the run belongs to one), show it there too. */
export async function autoLinkItemPhoto(db: PhotoDb & Pick<PrismaClient, "checklistItem">, photoId: string, checklistItemId: string) {
  const item = await db.checklistItem.findUnique({ where: { id: checklistItemId }, select: { workOrderId: true, checklist: { select: { workOrderId: true } } } });
  const workOrderId = item?.workOrderId ?? item?.checklist.workOrderId;
  if (!workOrderId) return null;
  await db.workOrderPhoto.createMany({ data: [{ workOrderId, photoId, stage: item?.workOrderId ? "BEFORE" : null }], skipDuplicates: true });
  return workOrderId;
}
