import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getOrganization } from "@/lib/org";
import { getStorage } from "@/lib/storage";
import { createPhoto } from "@/lib/photos/service";
import { autoLinkItemPhoto } from "@/lib/photos/ownership";
import { MAX_UPLOAD_BYTES, UnsupportedImageError } from "@/lib/photos/image";
import { resolvePhotoTarget } from "@/lib/photos/target";
import { PHOTO_STAGES } from "@/lib/validation";

export const runtime = "nodejs";

const str = (v: FormDataEntryValue | null) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** POST multipart/form-data: file + (propertyId | unitId | workOrderId | checklistItemId | hvacUnitId) [+ stage, caption, tags]. One image per request. */
export async function POST(req: Request) {
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data" }, { status: 400 });
  }
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "No image received" }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: `${file.name} is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB` }, { status: 413 });

  const org = await getOrganization();
  const target = await resolvePhotoTarget(prisma, org.id, {
    propertyId: str(fd.get("propertyId")),
    unitId: str(fd.get("unitId")),
    workOrderId: str(fd.get("workOrderId")),
    checklistItemId: str(fd.get("checklistItemId")),
    hvacUnitId: str(fd.get("hvacUnitId")),
  });
  if ("error" in target) return NextResponse.json({ error: target.error }, { status: 404 });

  const stageRaw = str(fd.get("stage"));
  const stage = stageRaw && (PHOTO_STAGES as readonly string[]).includes(stageRaw) ? (stageRaw as (typeof PHOTO_STAGES)[number]) : null;
  const user = await getCurrentUser();
  try {
    const photo = await createPhoto(
      { db: prisma, storage: getStorage() },
      {
        buffer: Buffer.from(await file.arrayBuffer()),
        originalName: file.name,
        target,
        stage,
        caption: str(fd.get("caption")),
        tags: str(fd.get("tags")) ?? undefined,
        uploadedById: user.id,
      },
    );
    if (target.checklistItemId) await autoLinkItemPhoto(prisma, photo.id, target.checklistItemId);
    revalidatePath("/", "layout");
    return NextResponse.json({ id: photo.id, takenAt: photo.takenAt, lat: photo.lat, lng: photo.lng, name: file.name }, { status: 201 });
  } catch (e) {
    if (e instanceof UnsupportedImageError) return NextResponse.json({ error: `${file.name}: ${e.message}` }, { status: 415 });
    console.error("photo upload failed", e);
    return NextResponse.json({ error: `${file.name}: upload failed` }, { status: 500 });
  }
}
