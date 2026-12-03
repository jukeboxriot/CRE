"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { getStorage } from "@/lib/storage";
import { deletePhotosByWhere } from "@/lib/photos/service";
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
