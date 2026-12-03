import path from "node:path";
import { LocalStorage } from "./local";
import { S3Storage, type S3Config } from "./s3";
import type { StorageAdapter } from "./types";

export type { StorageAdapter } from "./types";

export type StorageConfig = { driver: "local"; root: string } | { driver: "s3"; s3: S3Config };

/**
 * STORAGE_DRIVER=local (default) | s3
 *   local: UPLOAD_DIR (default ./uploads)
 *   s3:    S3_BUCKET (required), S3_REGION (default us-east-1), S3_ENDPOINT, S3_ACCESS_KEY_ID,
 *          S3_SECRET_ACCESS_KEY, S3_FORCE_PATH_STYLE=true, S3_PREFIX
 */
export function storageConfigFromEnv(env: Record<string, string | undefined>, cwd = process.cwd()): StorageConfig {
  const driver = (env.STORAGE_DRIVER ?? "local").toLowerCase();
  if (driver === "s3") {
    if (!env.S3_BUCKET) throw new Error("STORAGE_DRIVER=s3 requires S3_BUCKET");
    return {
      driver: "s3",
      s3: {
        bucket: env.S3_BUCKET,
        region: env.S3_REGION || "us-east-1",
        endpoint: env.S3_ENDPOINT || undefined,
        accessKeyId: env.S3_ACCESS_KEY_ID || undefined,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY || undefined,
        forcePathStyle: /^(1|true|yes)$/i.test(env.S3_FORCE_PATH_STYLE ?? ""),
        prefix: env.S3_PREFIX || undefined,
      },
    };
  }
  if (driver !== "local") throw new Error(`Unknown STORAGE_DRIVER "${env.STORAGE_DRIVER}" (use "local" or "s3")`);
  return { driver: "local", root: env.UPLOAD_DIR ? path.resolve(cwd, env.UPLOAD_DIR) : path.join(cwd, "uploads") };
}

export function createStorage(cfg: StorageConfig): StorageAdapter {
  return cfg.driver === "s3" ? new S3Storage(cfg.s3) : new LocalStorage(cfg.root);
}

const g = globalThis as unknown as { __storage?: StorageAdapter };
export function getStorage(): StorageAdapter {
  return (g.__storage ??= createStorage(storageConfigFromEnv(process.env)));
}
