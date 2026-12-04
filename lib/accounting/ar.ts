/**
 * Receivables (pure): payments are applied to a lease's open charges oldest-due first (FIFO), credits
 * (negative charges) first reduce the oldest open charges too. Aging buckets by days past due as of a date:
 * current (not yet due or 0-30 days), 31-60, 61-90, 90+.
 */
import { daysBetween, utcDay } from "./dates";
import type { Cents } from "./money";

export interface ArCharge {
  id: string;
  dueDate: Date;
  amountCents: Cents;
  type: string;
}
export interface ArPayment {
  date: Date;
  amountCents: Cents;
}

export const BUCKETS = ["current", "d31_60", "d61_90", "d90plus"] as const;
export type Bucket = (typeof BUCKETS)[number];
export const BUCKET_LABELS: Record<Bucket, string> = { current: "0-30 days", d31_60: "31-60", d61_90: "61-90", d90plus: "90+" };

export const bucketFor = (daysPastDue: number): Bucket =>
  daysPastDue <= 30 ? "current" : daysPastDue <= 60 ? "d31_60" : daysPastDue <= 90 ? "d61_90" : "d90plus";

export interface OpenItem {
  chargeId: string;
  type: string;
  dueDate: Date;
  openCents: Cents;
  daysPastDue: number;
  bucket: Bucket;
}

export interface Aging {
  billedCents: Cents;
  paidCents: Cents;
  /** billed - paid; negative = prepaid / unapplied credit. */
  balanceCents: Cents;
  buckets: Record<Bucket, Cents>;
  open: OpenItem[];
  unappliedCents: Cents;
  oldestDaysPastDue: number;
}

/** Charges with dueDate <= asOf and payments with date <= asOf count. */
export function ageReceivables(charges: ArCharge[], payments: ArPayment[], asOf: Date): Aging {
  const cut = utcDay(asOf);
  const ch = charges.filter((c) => utcDay(c.dueDate) <= cut).sort((a, b) => utcDay(a.dueDate) - utcDay(b.dueDate) || a.id.localeCompare(b.id));
  const paid = payments.filter((p) => utcDay(p.date) <= cut).reduce((s, p) => s + p.amountCents, 0);
  const billed = ch.reduce((s, c) => s + c.amountCents, 0);
  const credits = ch.filter((c) => c.amountCents < 0).reduce((s, c) => s - c.amountCents, 0);
  let pool = paid + credits;
  const open: OpenItem[] = [];
  for (const c of ch) {
    if (c.amountCents <= 0) continue;
    const applied = Math.min(pool, c.amountCents);
    pool -= applied;
    const left = c.amountCents - applied;
    if (left > 0) {
      const d = Math.max(0, daysBetween(c.dueDate, asOf));
      open.push({ chargeId: c.id, type: c.type, dueDate: c.dueDate, openCents: left, daysPastDue: d, bucket: bucketFor(d) });
    }
  }
  const buckets: Record<Bucket, Cents> = { current: 0, d31_60: 0, d61_90: 0, d90plus: 0 };
  for (const o of open) buckets[o.bucket] += o.openCents;
  return {
    billedCents: billed,
    paidCents: paid,
    balanceCents: billed - paid,
    buckets,
    open,
    unappliedCents: pool,
    oldestDaysPastDue: open.reduce((m, o) => Math.max(m, o.daysPastDue), 0),
  };
}
