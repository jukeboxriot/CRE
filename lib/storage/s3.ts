import { assertSafeKey, contentTypeForKey, type StorageAdapter } from "./types";

export type S3Config = {
  bucket: string;
  region: string;
  endpoint?: string; // MinIO, R2, Spaces, Backblaze, ... (omit for AWS)
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle?: boolean;
  prefix?: string; // key prefix inside the bucket
};

type Sender = { send(command: unknown): Promise<any> }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** S3-compatible storage. The AWS SDK is imported lazily so it only loads when this driver is used. */
export class S3Storage implements StorageAdapter {
  readonly driver = "s3" as const;
  private client?: Sender;
  constructor(private cfg: S3Config, client?: Sender) {
    this.client = client;
  }

  private key(key: string) {
    return `${this.cfg.prefix ? this.cfg.prefix.replace(/\/+$/, "") + "/" : ""}${assertSafeKey(key)}`;
  }

  private async sdk() {
    return import("@aws-sdk/client-s3");
  }

  private async getClient(): Promise<Sender> {
    if (this.client) return this.client;
    const { S3Client } = await this.sdk();
    const { region, endpoint, accessKeyId, secretAccessKey, forcePathStyle } = this.cfg;
    this.client = new S3Client({
      region,
      endpoint,
      forcePathStyle,
      credentials: accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined, // else the default AWS chain
    });
    return this.client;
  }

  async put(key: string, body: Buffer, contentType: string) {
    const { PutObjectCommand } = await this.sdk();
    await (await this.getClient()).send(
      new PutObjectCommand({ Bucket: this.cfg.bucket, Key: this.key(key), Body: body, ContentType: contentType, CacheControl: "private, max-age=31536000, immutable" }),
    );
  }

  async get(key: string) {
    const { GetObjectCommand } = await this.sdk();
    try {
      const res = await (await this.getClient()).send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: this.key(key) }));
      const bytes: Uint8Array = await res.Body.transformToByteArray();
      return { body: Buffer.from(bytes), contentType: res.ContentType ?? contentTypeForKey(key) };
    } catch (e) {
      const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === "NoSuchKey" || err.$metadata?.httpStatusCode === 404) return null;
      throw e;
    }
  }

  async delete(key: string) {
    const { DeleteObjectCommand } = await this.sdk();
    await (await this.getClient()).send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: this.key(key) }));
  }
}
