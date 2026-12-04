/** Date helpers for accounting. All dates are UTC midnight (the app's convention), compared by day. */
const DAY = 86_400_000;

export const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
export const yearStart = (y: number) => new Date(Date.UTC(y, 0, 1));
export const yearEnd = (y: number) => new Date(Date.UTC(y, 11, 31));
export const daysInYear = (y: number) => (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / DAY;
export const monthStartUtc = (y: number, m0: number) => new Date(Date.UTC(y, m0, 1));
export const monthEndUtc = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0));
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const parseIsoDay = (s: string | undefined | null): Date | null => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || isoDay(d) !== s ? null : d;
};
export const addMonthsUtc = (d: Date, n: number) => {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last)));
};
export const daysBetween = (a: Date, b: Date) => Math.round((utcDay(b) - utcDay(a)) / DAY);

export interface Interval {
  start: Date;
  end: Date | null; // inclusive; null = open-ended
}

/** Days (inclusive) of [from, to] covered by the union of the intervals. */
export function coveredDays(intervals: Interval[], from: Date, to: Date): number {
  const lo = utcDay(from);
  const hi = utcDay(to);
  const segs = intervals
    .map((i) => [Math.max(lo, utcDay(i.start)), Math.min(hi, i.end ? utcDay(i.end) : hi)] as const)
    .filter(([a, b]) => b >= a)
    .sort((x, y) => x[0] - y[0]);
  let days = 0;
  let curA = -Infinity;
  let curB = -Infinity;
  for (const [a, b] of segs) {
    if (a > curB + DAY) {
      if (curB >= curA && curA !== -Infinity) days += (curB - curA) / DAY + 1;
      curA = a;
      curB = b;
    } else curB = Math.max(curB, b);
  }
  if (curA !== -Infinity) days += (curB - curA) / DAY + 1;
  return Math.round(days);
}

export const daysInYearCovered = (intervals: Interval[], year: number) => coveredDays(intervals, yearStart(year), yearEnd(year));

/** Today's date in the project time zone (America/Toronto) as YYYY-MM-DD. */
export const todayIso = (tz = "America/Toronto", now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
export const todayUtcMidnight = () => new Date(`${todayIso()}T00:00:00Z`);
