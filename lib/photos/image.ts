import sharp, { type Metadata } from "sharp";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const FORMATS: Record<string, { ext: string; mime: string }> = {
  jpeg: { ext: "jpg", mime: "image/jpeg" },
  png: { ext: "png", mime: "image/png" },
  webp: { ext: "webp", mime: "image/webp" },
  gif: { ext: "gif", mime: "image/gif" },
  avif: { ext: "avif", mime: "image/avif" },
  heif: { ext: "heic", mime: "image/heic" },
  tiff: { ext: "tiff", mime: "image/tiff" },
};

export type ProcessedImage = {
  ext: string;
  mime: string;
  width: number;
  height: number;
  display: Buffer; // <=1600px JPEG, EXIF-rotated, metadata stripped
  thumb: Buffer; // <=400px JPEG
};

export class UnsupportedImageError extends Error {}

/** Validate the upload really is a supported image and make the display + thumbnail renditions. */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
  let meta: Metadata;
  try {
    meta = await sharp(input, { failOn: "error" }).metadata();
  } catch {
    throw new UnsupportedImageError("That file isn't a readable image.");
  }
  const fmt = meta.format ? FORMATS[meta.format] : undefined;
  if (!fmt || !meta.width || !meta.height) {
    throw new UnsupportedImageError(`Unsupported image type${meta.format ? ` (${meta.format})` : ""}. Use JPEG, PNG, WebP, GIF, AVIF, HEIC or TIFF.`);
  }
  // EXIF orientations 5-8 are rotated 90°: the displayed width/height are swapped.
  const swap = (meta.orientation ?? 1) >= 5;
  const render = (size: number, quality: number) =>
    sharp(input, { failOn: "none" }) // auto-orient from EXIF; sharp strips metadata on output by default
      .rotate()
      .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
  const [display, thumb] = await Promise.all([render(1600, 82), render(400, 74)]);
  return { ...fmt, width: swap ? meta.height : meta.width, height: swap ? meta.width : meta.height, display, thumb };
}
