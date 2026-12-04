/** Budgets (pure): copy forward, budget vs actual by line / category, month ranges. */
import { CATEGORY, GL_CATEGORIES, type GlCategory } from "./categories";
import { allocate, mulCents, pctRatio, splitEvenly, type Cents } from "./money";

export interface BudgetLineIn {
  category: GlCategory;
  description: string | null;
  recoverable: boolean;
  monthlyCents: Cents[];
}

export const annualOf = (l: { monthlyCents: Cents[] }) => l.monthlyCents.reduce((s, x) => s + x, 0);

/** Months [fromM0..toM0] (0-based, inclusive) of a 12-month array. */
export const sumMonths = (m: Cents[], fromM0: number, toM0: number) => m.slice(fromM0, toM0 + 1).reduce((s, x) => s + x, 0);

/** Copy lines into a new year, grown by `increasePct` (each month rounded; annual = sum of months). */
export function copyLines(lines: BudgetLineIn[], increasePct: number | string = 0): BudgetLineIn[] {
  const f = pctRatio(increasePct);
  const factor = { num: f.num + f.den, den: f.den };
  // Only the line fields: rows loaded from the DB also carry id/budgetId/order, which must not be copied.
  return lines.map((l) => ({ category: l.category, description: l.description, recoverable: l.recoverable, monthlyCents: l.monthlyCents.map((c) => mulCents(c, factor)) }));
}

/** Spread an annual amount evenly over 12 months (exact: the months add back to the annual). */
export const spreadAnnual = (annualCents: Cents) => splitEvenly(annualCents, 12);

/** Spread an annual amount with a seasonal profile (weights per month). */
export const spreadSeasonal = (annualCents: Cents, weights: number[]) => allocate(annualCents, weights);

export interface VarianceRow {
  key: string;
  category: GlCategory;
  label: string;
  recoverable: boolean;
  budgetCents: Cents;
  actualCents: Cents;
  /** budget - actual: positive = under budget (favorable for expenses). */
  varianceCents: Cents;
  variancePct: number | null;
}

/**
 * Budget vs actual for months [fromM0..toM0] of one year, by category + recoverable flag.
 * Expenses in categories with no budget line still show (budget 0).
 */
export function budgetVsActual(
  lines: BudgetLineIn[],
  expenses: { category: GlCategory; recoverable: boolean; amountCents: Cents; month0: number }[],
  fromM0 = 0,
  toM0 = 11,
): { rows: VarianceRow[]; totals: { budgetCents: Cents; actualCents: Cents; varianceCents: Cents; recoverableBudgetCents: Cents; recoverableActualCents: Cents } } {
  const map = new Map<string, VarianceRow>();
  const row = (category: GlCategory, recoverable: boolean) => {
    const key = `${category}:${recoverable ? "R" : "N"}`;
    let r = map.get(key);
    if (!r) {
      r = { key, category, label: CATEGORY[category].label, recoverable, budgetCents: 0, actualCents: 0, varianceCents: 0, variancePct: null };
      map.set(key, r);
    }
    return r;
  };
  for (const l of lines) row(l.category, l.recoverable).budgetCents += sumMonths(l.monthlyCents, fromM0, toM0);
  for (const e of expenses) if (e.month0 >= fromM0 && e.month0 <= toM0) row(e.category, e.recoverable).actualCents += e.amountCents;
  const order = (c: GlCategory) => GL_CATEGORIES.indexOf(c);
  const rows = [...map.values()]
    .map((r) => ({ ...r, varianceCents: r.budgetCents - r.actualCents, variancePct: r.budgetCents ? (r.budgetCents - r.actualCents) / r.budgetCents : null }))
    .sort((a, b) => Number(b.recoverable) - Number(a.recoverable) || order(a.category) - order(b.category));
  const sum = (f: (r: VarianceRow) => number, only?: boolean) => rows.filter((r) => only === undefined || r.recoverable === only).reduce((s, r) => s + f(r), 0);
  return {
    rows,
    totals: {
      budgetCents: sum((r) => r.budgetCents),
      actualCents: sum((r) => r.actualCents),
      varianceCents: sum((r) => r.varianceCents),
      recoverableBudgetCents: sum((r) => r.budgetCents, true),
      recoverableActualCents: sum((r) => r.actualCents, true),
    },
  };
}
