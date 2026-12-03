import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertSafeKey, contentTypeForKey, type StorageAdapter } from "./types";

/** Dev storage on the local disk. `root` is gitignored (default ./uploads, override with UPLOAD_DIR). */
export class LocalStorage implements StorageAdapter {
  readonly driver = "local" as const;
  readonly root: string;
  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private file(key: string) {
    const full = path.resolve(this.root, assertSafeKey(key));
    if (!full.startsWith(this.root + path.sep)) throw new Error("Storage key escapes the storage root");
    return full;
  }

  async put(key: string, body: Buffer, _contentType?: string) {
    const f = this.file(key);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, body);
  }

  async get(key: string) {
    try {
      return { body: await readFile(this.file(key)), contentType: contentTypeForKey(key) };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }

  async delete(key: string) {
    await rm(this.file(key), { force: true });
  }
}
