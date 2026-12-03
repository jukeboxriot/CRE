import { z } from "zod";

export type CriticalDate = { date: string; label: string };

const stored = z.array(z.object({ date: z.string(), label: z.string() }));

/** Read the free-form `Lease.criticalDates` JSON defensively. */
export function readCriticalDates(json: unknown): CriticalDate[] {
  const parsed = stored.safeParse(json);
  if (!parsed.success) return [];
  return parsed.data
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Editor format: one per line, `YYYY-MM-DD | Label`. */
export function criticalDatesToText(json: unknown): string {
  return readCriticalDates(json)
    .map((d) => `${d.date} | ${d.label}`)
    .join("\n");
}

export function parseCriticalDates(
  text: string,
): { ok: true; value: CriticalDate[] } | { ok: false; error: string } {
  const out: CriticalDate[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const [i, line] of lines.entries()) {
    const m = line.match(/^(\d{4}-\d{2}-\d{2})\s*\|\s*(.+)$/);
    if (!m) return { ok: false, error: `Line ${i + 1}: use "YYYY-MM-DD | Label"` };
    const d = new Date(`${m[1]}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== m[1]) {
      return { ok: false, error: `Line ${i + 1}: ${m[1]} is not a valid date` };
    }
    out.push({ date: m[1], label: m[2].trim() });
  }
  return { ok: true, value: out.sort((a, b) => a.date.localeCompare(b.date)) };
}
