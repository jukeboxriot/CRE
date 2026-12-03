"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { getStorage } from "@/lib/storage";
import { deletePhotosByWhere } from "@/lib/photos/service";
import { linkPhotosToHvacUnit, linkPhotosToWorkOrder, removePhotoFromHvacUnit, removePhotoFromWorkOrder } from "@/lib/photos/ownership";
import { parseTags } from "@/lib/photos/tags";
import { photoMetaSchema } from "@/lib/validation";

export type PhotoActionResult = { ok: true } | { ok: false; error: string };

export async function updatePhoto(id: string, meta: { caption?: string; tags?: string; stage?: string | null }): Promise<PhotoActionResult> {
  const org = await getOrganization();
  const p = photoMetaSchema.safeParse(meta);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Invalid photo details" };
  const found = await prisma.photo.findFirst({ where: { id, organizationId: org.id }, select: { id: true } });
  if (!found) return { ok: false, error: "Photo not found" };
  await prisma.photo.update({
    where: { id },
    data: { caption: p.data.caption, tags: parseTags(p.data.tags), stage: p.data.stage },
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deletePhoto(id: string): Promise<PhotoActionResult> {
  const org = await getOrganization();
  const n = await deletePhotosByWhere({ db: prisma, storage: getStorage() }, { id, organizationId: org.id });
  if (!n) return { ok: false, error: "Photo not found" };
  revalidatePath("/", "layout");
  return { ok: true };
}

// ------------------------------------------------------------------ photos on a work order
export type WorkOrderPhotoResult = { ok: true; message: string } | { ok: false; error: string };

const stageOf = (v: string | null | undefined) => {
  const r = photoMetaSchema.shape.stage.safeParse(v ? v : null);
  return r.success ? (r.data ?? null) : undefined;
};

/** Link existing property / unit / checklist photos to a work order. Nothing is copied or moved. */
export async function linkExistingPhotos(workOrderId: string, photoIds: string[], stage: string | null): Promise<WorkOrderPhotoResult> {
  const org = await getOrganization();
  const st = stageOf(stage);
  if (st === undefined) return { ok: false, error: "Invalid stage" };
  const r = await linkPhotosToWorkOrder(prisma, { organizationId: org.id, workOrderId, photoIds, stage: st });
  if ("error" in r) return { ok: false, error: r.error };
  revalidatePath("/", "layout");
  return { ok: true, message: `Linked ${r.linked} photo${r.linked === 1 ? "" : "s"}${r.skipped ? ` (${r.skipped} skipped: already linked or not from this property)` : ""}` };
}

/** Edit how a LINKED photo appears on one work order (phase + caption override). The photo itself is untouched. */
export async function updateWorkOrderPhoto(workOrderId: string, photoId: string, meta: { caption?: string; stage?: string | null }): Promise<PhotoActionResult> {
  const org = await getOrganization();
  const p = photoMetaSchema.pick({ caption: true, stage: true }).safeParse(meta);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Invalid photo details" };
  const r = await prisma.workOrderPhoto.updateMany({
    where: { workOrderId, photoId, workOrder: { organizationId: org.id } },
    data: { caption: p.data.caption ?? null, stage: p.data.stage ?? null },
  });
  if (!r.count) return { ok: false, error: "Photo is not linked to this work order" };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** "Remove from work order": unlink a linked photo; delete (or, if still linked elsewhere, release) one uploaded to it. */
export async function removeWorkOrderPhoto(workOrderId: string, photoId: string): Promise<WorkOrderPhotoResult> {
  const org = await getOrganization();
  const r = await removePhotoFromWorkOrder({ db: prisma, storage: getStorage() }, org.id, workOrderId, photoId);
  if (!r) return { ok: false, error: "Photo not found on this work order" };
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: r === "unlinked" ? "Removed from the work order. The photo is still on its property." : r === "deleted" ? "Photo deleted." : "Removed from the work order. Another work order still uses it, so it was kept on the property.",
  };
}

// ------------------------------------------------------------------ photos on an HVAC unit
/** Link existing property / suite / checklist photos to an HVAC unit. Nothing is copied or moved. */
export async function linkExistingPhotosToHvac(hvacUnitId: string, photoIds: string[]): Promise<WorkOrderPhotoResult> {
  const org = await getOrganization();
  const r = await linkPhotosToHvacUnit(prisma, { organizationId: org.id, hvacUnitId, photoIds });
  if ("error" in r) return { ok: false, error: r.error };
  revalidatePath("/", "layout");
  return { ok: true, message: `Linked ${r.linked} photo${r.linked === 1 ? "" : "s"}${r.skipped ? ` (${r.skipped} skipped: already linked or not from this property)` : ""}` };
}

/** Edit how a LINKED photo is captioned on one HVAC unit. The photo itself is untouched. */
export async function updateHvacPhoto(hvacUnitId: string, photoId: string, meta: { caption?: string }): Promise<PhotoActionResult> {
  const org = await getOrganization();
  const p = photoMetaSchema.pick({ caption: true }).safeParse(meta);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Invalid caption" };
  const r = await prisma.hvacUnitPhoto.updateMany({ where: { hvacUnitId, photoId, hvacUnit: { organizationId: org.id } }, data: { caption: p.data.caption ?? null } });
  if (!r.count) return { ok: false, error: "Photo is not linked to this unit" };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** "Remove from unit": unlink a linked photo; delete (or, if still linked elsewhere, release) one uploaded to the unit. */
export async function removeHvacPhoto(hvacUnitId: string, photoId: string): Promise<WorkOrderPhotoResult> {
  const org = await getOrganization();
  const r = await removePhotoFromHvacUnit({ db: prisma, storage: getStorage() }, org.id, hvacUnitId, photoId);
  if (!r) return { ok: false, error: "Photo not found on this unit" };
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: r === "unlinked" ? "Removed from the unit. The photo is still on its property." : r === "deleted" ? "Photo deleted." : "Removed from the unit. Something else still uses it, so it was kept on the property.",
  };
}
