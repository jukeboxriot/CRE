import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { getStorage } from "@/lib/storage";

export const runtime = "nodejs";

/** GET /api/photos/:id/(thumb|display|original)[?download=1] — streams from the storage adapter, org-scoped. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; variant: string }> }) {
  const { id, variant } = await params;
  if (!["thumb", "display", "original"].includes(variant)) return new Response("Not found", { status: 404 });
  const org = await getOrganization();
  const photo = await prisma.photo.findFirst({
    where: { id, organizationId: org.id },
    select: { storageKey: true, displayKey: true, thumbKey: true, mimeType: true, originalName: true },
  });
  if (!photo) return new Response("Not found", { status: 404 });
  const key = (variant === "thumb" ? photo.thumbKey : variant === "display" ? photo.displayKey : null) ?? photo.storageKey;
  const obj = await getStorage().get(key);
  if (!obj) return new Response("File missing from storage", { status: 404 });
  const headers: Record<string, string> = {
    "Content-Type": variant === "original" ? (photo.mimeType ?? obj.contentType ?? "application/octet-stream") : "image/jpeg",
    "Content-Length": String(obj.body.length),
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  };
  if (variant === "original" && new URL(req.url).searchParams.get("download")) {
    headers["Content-Disposition"] = `attachment; filename="${(photo.originalName ?? `photo-${id}`).replace(/[^\w.\- ]/g, "_")}"`;
  }
  return new Response(new Uint8Array(obj.body), { headers });
}
