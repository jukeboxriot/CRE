import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import piexif from "piexifjs";
import { extractExif, parseExifDate, plausibleTakenAt, validGps } from "./exif";
import { processImage, UnsupportedImageError } from "./image";
import { parseTags } from "./tags";
import { LocalStorage } from "../storage/local";
import { S3Storage } from "../storage/s3";
import { assertSafeKey } from "../storage/types";
import { createStorage, storageConfigFromEnv } from "../storage";

async function jpegWithExif(opts: { lat?: number; lng?: number; date?: string; w?: number; h?: number; orientation?: number }) {
  const base = await sharp({ create: { width: opts.w ?? 800, height: opts.h ?? 600, channels: 3, background: "#446688" } }).jpeg().toBuffer();
  const zeroth: Record<number, unknown> = {};
  if (opts.orientation) zeroth[piexif.ImageIFD.Orientation] = opts.orientation;
  const exif: Record<number, unknown> = {};
  if (opts.date) exif[piexif.ExifIFD.DateTimeOriginal] = opts.date;
  const gps: Record<number, unknown> = {};
  if (opts.lat !== undefined && opts.lng !== undefined) {
    gps[piexif.GPSIFD.GPSLatitudeRef] = opts.lat < 0 ? "S" : "N";
    gps[piexif.GPSIFD.GPSLatitude] = piexif.GPSHelper.degToDmsRational(Math.abs(opts.lat));
    gps[piexif.GPSIFD.GPSLongitudeRef] = opts.lng < 0 ? "W" : "E";
    gps[piexif.GPSIFD.GPSLongitude] = piexif.GPSHelper.degToDmsRational(Math.abs(opts.lng));
  }
  const bytes = piexif.insert(piexif.dump({ "0th": zeroth, Exif: exif, GPS: gps }), base.toString("binary"));
  return Buffer.from(bytes, "binary");
}

test("parseExifDate: with an offset it is an exact instant", () => {
  assert.equal(parseExifDate("2026:12:03 10:15:30", "+01:00")?.toISOString(), "2026-12-03T09:15:30.000Z");
  assert.equal(parseExifDate("2026:12:03 10:15:30", "-05:00")?.toISOString(), "2026-12-03T15:15:30.000Z");
});
test("parseExifDate: without an offset it is server-local time; junk is rejected", () => {
  assert.equal(parseExifDate("2026:12:03 10:15:30")?.getTime(), new Date(2026, 11, 3, 10, 15, 30).getTime());
  assert.equal(parseExifDate("0000:00:00 00:00:00"), undefined);
  assert.equal(parseExifDate("not a date"), undefined);
  assert.equal(parseExifDate(undefined), undefined);
});
test("plausibleTakenAt rejects factory-reset and far-future dates", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  assert.equal(plausibleTakenAt(new Date("1970-01-01T00:00:00Z"), now), undefined);
  assert.equal(plausibleTakenAt(new Date("2027-06-01T00:00:00Z"), now), undefined);
  assert.ok(plausibleTakenAt(new Date("2026-12-03T08:00:00Z"), now));
});
test("validGps rounds, and rejects 0,0 / out of range / non-numbers", () => {
  assert.deepEqual(validGps(30.4707123456, -97.8032987654), { lat: 30.470712, lng: -97.803299 });
  assert.equal(validGps(0, 0), undefined);
  assert.equal(validGps(91, 10), undefined);
  assert.equal(validGps("1", 2), undefined);
});

test("extractExif reads GPS and taken-at from a real JPEG", async () => {
  const buf = await jpegWithExif({ lat: 30.4707, lng: -97.8032, date: "2026:11:20 14:05:09" });
  const e = await extractExif(buf);
  assert.ok(Math.abs(e.lat! - 30.4707) < 1e-4 && Math.abs(e.lng! + 97.8032) < 1e-4, JSON.stringify(e));
  assert.equal(e.takenAt?.getTime(), new Date(2026, 10, 20, 14, 5, 9).getTime()); // no offset tag: server-local time
});
test("extractExif on an image without EXIF returns {} and never throws", async () => {
  const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#fff" } }).png().toBuffer();
  assert.deepEqual(await extractExif(png), {});
  assert.deepEqual(await extractExif(Buffer.from("garbage")), {});
});

test("processImage makes bounded JPEG renditions and keeps the real dimensions", async () => {
  const buf = await jpegWithExif({ w: 3200, h: 2400 });
  const p = await processImage(buf);
  assert.equal(p.ext, "jpg");
  assert.equal(p.mime, "image/jpeg");
  assert.deepEqual([p.width, p.height], [3200, 2400]);
  const d = await sharp(p.display).metadata();
  const t = await sharp(p.thumb).metadata();
  assert.equal(d.format, "jpeg");
  assert.equal(Math.max(d.width!, d.height!), 1600);
  assert.equal(Math.max(t.width!, t.height!), 400);
  assert.equal(d.exif, undefined, "metadata (incl. GPS) is stripped from renditions");
});
test("processImage auto-orients and swaps dimensions for rotated EXIF", async () => {
  const buf = await jpegWithExif({ w: 800, h: 600, orientation: 6 });
  const p = await processImage(buf);
  assert.deepEqual([p.width, p.height], [600, 800]);
  const d = await sharp(p.display).metadata();
  assert.deepEqual([d.width, d.height], [600, 800]);
});
test("processImage rejects non-images and unsupported formats", async () => {
  await assert.rejects(processImage(Buffer.from("hello")), UnsupportedImageError);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
  await assert.rejects(processImage(svg), UnsupportedImageError);
});

test("parseTags lower-cases, trims, de-duplicates and caps", () => {
  assert.deepEqual(parseTags("Leak, ceiling  ,LEAK,\n roof damage"), ["leak", "ceiling", "roof damage"]);
  assert.deepEqual(parseTags(["A", " a ", "b"]), ["a", "b"]);
  assert.deepEqual(parseTags(null), []);
  assert.equal(parseTags(Array.from({ length: 30 }, (_, i) => `t${i}`)).length, 12);
});

test("assertSafeKey blocks traversal and odd keys", () => {
  assert.equal(assertSafeKey("org/2026/abc/original.jpg"), "org/2026/abc/original.jpg");
  for (const bad of ["../x", "a/../b", "/abs", "a//b", "a/b c.jpg", "", "a/..b/c", ".hidden/x"]) assert.throws(() => assertSafeKey(bad), /Unsafe storage key/, bad);
});

test("LocalStorage round-trips, 404s missing keys, deletes idempotently and stays in its root", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "cre-store-"));
  try {
    const s = new LocalStorage(root);
    await s.put("o/2026/p1/thumb.jpg", Buffer.from("hello"), "image/jpeg");
    const got = await s.get("o/2026/p1/thumb.jpg");
    assert.equal(got?.body.toString(), "hello");
    assert.equal(got?.contentType, "image/jpeg");
    assert.equal(await s.get("o/2026/p1/nope.jpg"), null);
    await s.delete("o/2026/p1/thumb.jpg");
    await s.delete("o/2026/p1/thumb.jpg");
    assert.equal(await s.get("o/2026/p1/thumb.jpg"), null);
    await assert.rejects(s.put("../escape.jpg", Buffer.from("x"), "image/jpeg"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("S3Storage sends the right commands (stubbed client) and maps NoSuchKey to null", async () => {
  const calls: { name: string; input: Record<string, unknown> }[] = [];
  const store = new Map<string, Buffer>();
  const client = {
    async send(cmd: { constructor: { name: string }; input: Record<string, any> }) {
      calls.push({ name: cmd.constructor.name, input: cmd.input });
      const k = cmd.input.Key as string;
      if (cmd.constructor.name === "PutObjectCommand") store.set(k, cmd.input.Body);
      if (cmd.constructor.name === "GetObjectCommand") {
        if (!store.has(k)) throw Object.assign(new Error("nf"), { name: "NoSuchKey" });
        return { ContentType: "image/jpeg", Body: { transformToByteArray: async () => new Uint8Array(store.get(k)!) } };
      }
      if (cmd.constructor.name === "DeleteObjectCommand") store.delete(k);
      return {};
    },
  };
  const s3 = new S3Storage({ bucket: "b", region: "us-east-1", prefix: "cre/" }, client);
  await s3.put("o/p/original.jpg", Buffer.from("abc"), "image/jpeg");
  assert.equal(calls[0].input.Key, "cre/o/p/original.jpg");
  assert.equal(calls[0].input.Bucket, "b");
  assert.equal((await s3.get("o/p/original.jpg"))?.body.toString(), "abc");
  assert.equal(await s3.get("o/p/missing.jpg"), null);
  await s3.delete("o/p/original.jpg");
  assert.equal(store.size, 0);
});

test("storageConfigFromEnv: local by default, s3 needs a bucket, bad drivers throw", () => {
  const c = storageConfigFromEnv({}, "/app");
  assert.deepEqual(c, { driver: "local", root: "/app/uploads" });
  assert.equal(createStorage(c).driver, "local");
  assert.deepEqual(storageConfigFromEnv({ UPLOAD_DIR: "/data/up" }, "/app"), { driver: "local", root: "/data/up" });
  assert.throws(() => storageConfigFromEnv({ STORAGE_DRIVER: "s3" }));
  const s3 = storageConfigFromEnv({ STORAGE_DRIVER: "s3", S3_BUCKET: "b", S3_ENDPOINT: "http://minio:9000", S3_FORCE_PATH_STYLE: "true" });
  assert.equal(s3.driver, "s3");
  assert.equal(s3.driver === "s3" && s3.s3.forcePathStyle, true);
  assert.equal(s3.driver === "s3" && s3.s3.region, "us-east-1");
  assert.throws(() => storageConfigFromEnv({ STORAGE_DRIVER: "ftp" }));
});
