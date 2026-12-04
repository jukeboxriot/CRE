/**
 * Operating statement / NOI (pure, accrual basis).
 *  Income   = tenant charges billed in the period (base rent, recoveries, true-ups, fees) by due date.
 *  Expenses = operating expenses recorded in the period (all categories, recoverable or not).
 *  NOI      = income - expenses.
 */
import { CATEGORY, GL_CATEGORIES, type GlCategory } from "./categories";
import type { Cents } from "./money";

export const INCOME_TYPES = ["BASE_RENT", "CAM", "REPAIRS", "TAXES", "INSURANCE", "CAM_TRUE_UP", "LATE_FEE", "OTHER"] as const;
export type IncomeType = (typeof INCOME_TYPES)[number];
export const INCOME_LABELS: Record<IncomeType, string> = {
  BASE_RENT: "Base rent",
  CAM: "CAM recoveries",
  REPAIRS: "Repairs recoveries",
  TAXES: "Tax recoveries",
  INSURANCE: "Insurance recoveries",
  CAM_TRUE_UP: "Reconciliation true-ups",
  LATE_FEE: "Late fees",
  OTHER: "Other income",
};

export interface Period {
  key: string; // "2026-03" or "2026"
  label: string;
}

export function periodsBetween(from: Date, to: Date, by: "month" | "year"): Period[] {
  const out: Period[] = [];
  if (by === "year") {
    for (let y = from.getUTCFullYear(); y <= to.getUTCFullYear(); y++) out.push({ key: String(y), label: String(y) });
    return out;
  }
  let y = from.getUTCFullYear();
  let m = from.getUTCMonth();
  while (y < to.getUTCFullYear() || (y === to.getUTCFullYear() && m <= to.getUTCMonth())) {
    const d = new Date(Date.UTC(y, m, 1));
    out.push({ key: `${y}-${String(m + 1).padStart(2, "0")}`, label: d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) });
    m++;
    if (m > 11) {
      m = 0;
      y++;
    }
  }
  return out;
}

export const periodKey = (d: Date, by: "month" | "year") =>
  by === "year" ? String(d.getUTCFullYear()) : `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

export interface StatementLine {
  key: string;
  label: string;
  byPeriod: Record<string, Cents>;
  totalCents: Cents;
}

export interface OperatingStatement {
  periods: Period[];
  income: StatementLine[];
  expenses: StatementLine[];
  totalIncome: StatementLine;
  totalExpenses: StatementLine;
  noi: StatementLine;
}

export function operatingStatement(
  charges: { type: string; dueDate: Date; amountCents: Cents }[],
  expenses: { category: GlCategory; date: Date; amountCents: Cents }[],
  from: Date,
  to: Date,
  by: "month" | "year",
): OperatingStatement {
  const periods = periodsBetween(from, to, by);
  const blank = () => Object.fromEntries(periods.map((p) => [p.key, 0])) as Record<string, Cents>;
  const inRange = (d: Date) => d.getTime() >= from.getTime() && d.getTime() <= to.getTime();
  const line = (key: string, label: string): StatementLine => ({ key, label, byPeriod: blank(), totalCents: 0 });
  const inc = new Map<string, StatementLine>(INCOME_TYPES.map((t) => [t, line(t, INCOME_LABELS[t])]));
  const exp = new Map<string, StatementLine>(GL_CATEGORIES.map((c) => [c, line(c, CATEGORY[c].label)]));
  const post = (l: StatementLine, d: Date, c: Cents) => {
    const k = periodKey(d, by);
    if (!(k in l.byPeriod)) return;
    l.byPeriod[k] += c;
    l.totalCents += c;
  };
  for (const c of charges) if (inRange(c.dueDate)) post(inc.get(c.type) ?? inc.get("OTHER")!, c.dueDate, c.amountCents);
  for (const e of expenses) if (inRange(e.date)) post(exp.get(e.category)!, e.date, e.amountCents);
  const income = [...inc.values()].filter((l) => l.totalCents !== 0 || Object.values(l.byPeriod).some((v) => v !== 0));
  const expensesL = [...exp.values()].filter((l) => l.totalCents !== 0 || Object.values(l.byPeriod).some((v) => v !== 0));
  const total = (key: string, label: string, ls: StatementLine[]) => {
    const t = line(key, label);
    for (const l of ls) for (const p of periods) t.byPeriod[p.key] += l.byPeriod[p.key];
    t.totalCents = ls.reduce((s, l) => s + l.totalCents, 0);
    return t;
  };
  const totalIncome = total("total_income", "Total income", income);
  const totalExpenses = total("total_expenses", "Total operating expenses", expensesL);
  const noi = line("noi", "Net operating income");
  for (const p of periods) noi.byPeriod[p.key] = totalIncome.byPeriod[p.key] - totalExpenses.byPeriod[p.key];
  noi.totalCents = totalIncome.totalCents - totalExpenses.totalCents;
  return { periods, income, expenses: expensesL, totalIncome, totalExpenses, noi };
}

/** Lease expiration schedule by year of expiry (leases in force as of `asOf`; open-ended shown separately). */
export function expirationSchedule(
  leases: { endDate: Date | null; sqFt: number | null; baseAnnualCents: Cents }[],
  totalSqFt: number,
  asOf: Date,
  years = 10,
) {
  const y0 = asOf.getUTCFullYear();
  const rows = Array.from({ length: years }, (_, i) => ({ year: y0 + i, label: String(y0 + i), count: 0, sqFt: 0, baseAnnualCents: 0, pctOfGla: 0 }));
  const later = { year: y0 + years, label: `${y0 + years}+`, count: 0, sqFt: 0, baseAnnualCents: 0, pctOfGla: 0 };
  const open = { year: 0, label: "Month-to-month / open", count: 0, sqFt: 0, baseAnnualCents: 0, pctOfGla: 0 };
  for (const l of leases) {
    const r = !l.endDate ? open : l.endDate.getUTCFullYear() - y0 < years ? rows[Math.max(0, l.endDate.getUTCFullYear() - y0)] : later;
    r.count++;
    r.sqFt += l.sqFt ?? 0;
    r.baseAnnualCents += l.baseAnnualCents;
  }
  const all = [...rows, later, open];
  for (const r of all) r.pctOfGla = totalSqFt > 0 ? r.sqFt / totalSqFt : 0;
  let cum = 0;
  return all.map((r) => {
    cum += r.pctOfGla;
    return { ...r, cumulativePct: r.year === 0 ? null : cum };
  });
}
