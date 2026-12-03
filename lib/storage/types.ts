/** Where photo bytes live. Implementations: local disk (dev) and S3-compatible object storage (optional). */
export interface StorageAdapter {
  readonly driver: "local" | "s3";
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** Returns null when the object doesn't exist. */
  get(key: string): Promise<{ body: Buffer; contentType?: string } | null>;
  /** Deleting a missing object is not an error. */
  delete(key: string): Promise<void>;
}

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Keys look like `<org>/<yyyy>/<photoId>/original.jpg`. Reject anything that could escape the storage root. */
export function assertSafeKey(key: string): string {
  const parts = key.split("/");
  if (!key || key.length > 300 || parts.some((p) => !SEGMENT.test(p) || p === "." || p === ".." || p.includes(".."))) {
    throw new Error(`Unsafe storage key: ${JSON.stringify(key)}`);
  }
  return key;
}

const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  tif: "image/tiff",
  tiff: "image/tiff",
  heic: "image/heic",
  heif: "image/heif",
};
export const contentTypeForKey = (key: string) => TYPES[key.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
