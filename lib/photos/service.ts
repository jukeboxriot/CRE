import { randomUUID } from "node:crypto";
import type { Prisma, PhotoStage, PrismaClient } from "@prisma/client";
import type { StorageAdapter } from "@/lib/storage/types";
import { extractExif } from "./exif";
import { processImage } from "./image";
import { parseTags } from "./tags";

export type PhotoDeps = { db: PrismaClient; storage: StorageAdapter };

/** Where a photo is attached. propertyId is always set (derived from the unit / work order / checklist). */
export type PhotoTarget = {
  organizationId: string;
  propertyId?: string | null;
  unitId?: string | null;
  workOrderId?: string | null;
  checklistItemId?: string | null;
  assetId?: string | null;
  hvacUnitId?: string | null;
};

export type NewPhoto = {
  buffer: Buffer;
  originalName?: string;
  target: PhotoTarget;
  stage?: PhotoStage | null;
  caption?: string | null;
  tags?: string[] | string;
  uploadedById?: string | null;
  /** Used instead of EXIF (seed data, or a manual correction). */
  overrides?: { takenAt?: Date; lat?: number; lng?: number };
};

/** Store the original + renditions, record EXIF taken-at/GPS, and create the Photo row (GPS as a PostGIS point). */
export async function createPhoto({ db, storage }: PhotoDeps, input: NewPhoto) {
  const img = await processImage(input.buffer);
  const exif = await extractExif(input.buffer);
  const takenAt = input.overrides?.takenAt ?? exif.takenAt ?? new Date();
  const lat = input.overrides?.lat ?? exif.lat;
  const lng = input.overrides?.lng ?? exif.lng;

  const id = randomUUID();
  const dir = `${input.target.organizationId}/${takenAt.getUTCFullYear()}/${id}`;
  const keys = { storageKey: `${dir}/original.${img.ext}`, displayKey: `${dir}/display.jpg`, thumbKey: `${dir}/thumb.jpg` };
  await Promise.all([
    storage.put(keys.storageKey, input.buffer, img.mime),
    storage.put(keys.displayKey, img.display, "image/jpeg"),
    storage.put(keys.thumbKey, img.thumb, "image/jpeg"),
  ]);
  try {
    const photo = await db.photo.create({
      data: {
        id,
        organizationId: input.target.organizationId,
        url: `/api/photos/${id}/original`,
        ...keys,
        mimeType: img.mime,
        sizeBytes: input.buffer.length,
        width: img.width,
        height: img.height,
        originalName: input.originalName?.slice(0, 200),
        caption: input.caption?.trim() || undefined,
        tags: parseTags(input.tags),
        stage: input.stage ?? undefined,
        takenAt,
        uploadedById: input.uploadedById ?? undefined,
        propertyId: input.target.propertyId ?? undefined,
        unitId: input.target.unitId ?? undefined,
        workOrderId: input.target.workOrderId ?? undefined,
        checklistItemId: input.target.checklistItemId ?? undefined,
        assetId: input.target.assetId ?? undefined,
        hvacUnitId: input.target.hvacUnitId ?? undefined,
      },
    });
    if (lat !== undefined && lng !== undefined) {
      await db.$executeRaw`UPDATE "Photo" SET geotag = ST_SetSRID(ST_MakePoint(${lng}::double precision, ${lat}::double precision), 4326) WHERE id = ${id}`;
    }
    return { ...photo, lat: lat ?? null, lng: lng ?? null, gpsFromExif: input.overrides?.lat === undefined && lat !== undefined };
  } catch (e) {
    await Promise.allSettled(Object.values(keys).map((k) => storage.delete(k)));
    throw e;
  }
}

/**
 * Delete photos matching `where` outright: stored files, renditions and rows (links cascade).
 * Use the ownership helpers (cleanupWorkOrderPhotos etc.) when the photos' owner is being deleted,
 * so photos still linked from a work order are kept.
 */
export async function deletePhotosByWhere({ db, storage }: PhotoDeps, where: Prisma.PhotoWhereInput) {
  const photos = await db.photo.findMany({ where, select: { id: true, storageKey: true, displayKey: true, thumbKey: true } });
  for (const p of photos) {
    await Promise.allSettled([p.storageKey, p.displayKey, p.thumbKey].filter((k): k is string => !!k).map((k) => storage.delete(k)));
  }
  await db.photo.deleteMany({ where: { id: { in: photos.map((p) => p.id) } } });
  return photos.length;
}
