/**
 * Exact money math for accounting. Amounts are INTEGER CENTS (number, always a safe integer).
 * Fractions (shares, percentages, occupancy) are exact rationals over BigInt, so multiplying an amount by a
 * share never drifts: the only rounding is one half-up round to the cent per multiplication.
 */
export type Cents = number;

export interface Ratio {
  num: bigint;
  den: bigint; // always > 0
}

export const ratio = (num: bigint | number, den: bigint | number = 1n): Ratio => {
  let n = BigInt(num);
  let d = BigInt(den);
  if (d === 0n) throw new Error("ratio: zero denominator");
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcd(n < 0n ? -n : n, d);
  return g > 1n ? { num: n / g, den: d / g } : { num: n, den: d };
};

function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}

export const ZERO: Ratio = { num: 0n, den: 1n };
export const ONE: Ratio = { num: 1n, den: 1n };

/** Parse a decimal string / number / Prisma.Decimal ("95.5", 12, "0.0375") exactly. */
export function parseRatio(v: { toString(): string } | number | string): Ratio {
  const s = String(v).trim();
  const m = /^(-?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(s);
  if (!m || (m[2] === "" && (m[3] ?? "") === "")) throw new Error(`parseRatio: not a number: ${s}`);
  const frac = m[3] ?? "";
  let num = BigInt((m[2] || "0") + frac);
  let den = 10n ** BigInt(frac.length);
  const exp = m[4] ? Number(m[4]) : 0;
  if (exp > 0) num *= 10n ** BigInt(exp);
  if (exp < 0) den *= 10n ** BigInt(-exp);
  return ratio(m[1] ? -num : num, den);
}

/** A percentage ("95" -> 95/100). */
export const pctRatio = (v: { toString(): string } | number | string): Ratio => mul(parseRatio(v), ratio(1, 100));

export const mul = (a: Ratio, b: Ratio): Ratio => ratio(a.num * b.num, a.den * b.den);
export const div = (a: Ratio, b: Ratio): Ratio => ratio(a.num * b.den, a.den * b.num);
export const add = (a: Ratio, b: Ratio): Ratio => ratio(a.num * b.den + b.num * a.den, a.den * b.den);
export const sub = (a: Ratio, b: Ratio): Ratio => ratio(a.num * b.den - b.num * a.den, a.den * b.den);
export const cmp = (a: Ratio, b: Ratio): number => {
  const l = a.num * b.den;
  const r = b.num * a.den;
  return l < r ? -1 : l > r ? 1 : 0;
};
export const minR = (a: Ratio, b: Ratio) => (cmp(a, b) <= 0 ? a : b);
export const clamp01 = (r: Ratio) => (cmp(r, ZERO) < 0 ? ZERO : cmp(r, ONE) > 0 ? ONE : r);
export const toNumber = (r: Ratio) => Number(r.num) / Number(r.den);

/** Round a rational number of cents half away from zero to whole cents. */
export function roundCents(r: Ratio): Cents {
  const neg = r.num < 0n;
  const n = neg ? -r.num : r.num;
  const q = (2n * n + r.den) / (2n * r.den); // floor(n/den + 1/2)
  const out = Number(neg ? -q : q);
  return out === 0 ? 0 : out; // never -0
}

/** cents x ratio, rounded half-up to the cent. */
export const mulCents = (c: Cents, r: Ratio): Cents => roundCents(mul(ratio(BigInt(c)), r));

/** Dollars (number/string/Decimal) -> cents, exactly (no 0.1 + 0.2 issues). */
export const toCents = (v: { toString(): string } | number | string | null | undefined): Cents =>
  v == null || v === "" ? 0 : roundCents(mul(parseRatio(v), ratio(100)));

export const sumCents = (xs: Cents[]): Cents => xs.reduce((s, x) => s + x, 0);

/** Split a total into n parts that add back up exactly (remainder cents go to the first parts). */
export function splitEvenly(total: Cents, n: number): Cents[] {
  if (n <= 0) return [];
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const base = Math.floor(abs / n);
  const rem = abs - base * n;
  return Array.from({ length: n }, (_, i) => sign * (base + (i < rem ? 1 : 0)) || 0);
}

/** Allocate a total across weights so the parts sum exactly to the total (largest remainder method). */
export function allocate(total: Cents, weights: number[]): Cents[] {
  const w = weights.map((x) => BigInt(Math.max(0, Math.round(x))));
  const W = w.reduce((s, x) => s + x, 0n);
  if (W === 0n) return splitEvenly(total, weights.length);
  const T = BigInt(total);
  const raw = w.map((x) => (T * x) / W);
  const rems = w.map((x, i) => ({ i, r: T * x - raw[i] * W }));
  let left = T - raw.reduce((s, x) => s + x, 0n);
  const out = raw.slice();
  rems.sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.i - b.i));
  const step = left >= 0n ? 1n : -1n;
  for (let k = 0; left !== 0n; k = (k + 1) % out.length) {
    out[rems[k].i] += step;
    left -= step;
  }
  return out.map(Number);
}

/** "$1,234.56"; credits as "-$1,234.56" or "($1,234.56)" with `parens`; `noCents` rounds to whole dollars. */
export function fmtCents(c: Cents, opts: { parens?: boolean; noCents?: boolean } = {}): string {
  const abs = Math.abs(c);
  const body = opts.noCents
    ? `$${Math.round(abs / 100).toLocaleString("en-US")}`
    : `$${Math.floor(abs / 100).toLocaleString("en-US")}.${String(abs % 100).padStart(2, "0")}`;
  if (c >= 0 || body === "$0" || body === "$0.00") return body;
  return opts.parens ? `(${body})` : `-${body}`;
}

/** Cents as a plain decimal string for CSV ("1234.56", "-0.05"). */
export const centsStr = (c: Cents) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}`;
