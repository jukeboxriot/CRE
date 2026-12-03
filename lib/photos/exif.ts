import exifr from "exifr";

export type PhotoExif = { takenAt?: Date; lat?: number; lng?: number };

/**
 * EXIF stores "YYYY:MM:DD HH:MM:SS" with no zone (optionally an OffsetTime* tag like "+01:00").
 * With an offset the instant is exact; without one it's read as the server's local time.
 */
export function parseExifDate(raw: unknown, offset?: unknown): Date | undefined {
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? undefined : raw;
  if (typeof raw !== "string") return undefined;
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw.trim());
  if (!m) return undefined;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return undefined;
  const off = typeof offset === "string" ? /^([+-])(\d{2}):?(\d{2})$/.exec(offset.trim()) : null;
  const date = off
    ? new Date(Date.UTC(y, mo - 1, d, h, mi, s) - (off[1] === "-" ? -1 : 1) * (Number(off[2]) * 60 + Number(off[3])) * 60_000)
    : new Date(y, mo - 1, d, h, mi, s);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Sanity-check a camera date: some cameras write 0000:00:00 or a factory-reset 2000/1970 date. */
export function plausibleTakenAt(d: Date | undefined, now = new Date()): Date | undefined {
  if (!d) return undefined;
  if (d.getUTCFullYear() < 1995) return undefined;
  if (d.getTime() > now.getTime() + 36 * 3600_000) return undefined;
  return d;
}

/** Phones with no GPS fix write 0,0; out-of-range values are junk. */
export function validGps(lat: unknown, lng: unknown): { lat: number; lng: number } | undefined {
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) return undefined;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

/** Read taken-at and GPS from an image buffer. Never throws: missing/unreadable EXIF just yields {}. */
export async function extractExif(buf: Buffer): Promise<PhotoExif> {
  const out: PhotoExif = {};
  try {
    const t = await exifr.parse(buf, { pick: ["DateTimeOriginal", "CreateDate", "OffsetTimeOriginal", "OffsetTime"], reviveValues: false });
    const when = plausibleTakenAt(parseExifDate(t?.DateTimeOriginal ?? t?.CreateDate, t?.OffsetTimeOriginal ?? t?.OffsetTime));
    if (when) out.takenAt = when;
  } catch {
    /* no EXIF */
  }
  try {
    const g = await exifr.gps(buf);
    const ok = validGps(g?.latitude, g?.longitude);
    if (ok) Object.assign(out, ok);
  } catch {
    /* no GPS */
  }
  return out;
}
