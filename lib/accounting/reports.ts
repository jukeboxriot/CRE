/** Server-side report builders used by the accounting pages and the CSV export. */
import { prisma } from "@/lib/prisma";
import { budgetVsActual, type BudgetLineIn } from "./budget";
import type { GlCategory } from "./categories";
import { categoryLabel } from "./categories";
import { parseIsoDay, todayUtcMidnight, yearEnd, yearStart } from "./dates";
import { centsStr } from "./money";
import { receivables, rentRoll } from "./service";
import { expirationSchedule, operatingStatement } from "./statements";
import { BUCKETS, BUCKET_LABELS } from "./ar";

export interface Filters {
  from: Date;
  to: Date;
  propertyId?: string;
  by: "month" | "year";
  asOf: Date;
}

/** Parse ?from=&to=&propertyId=&by=&asOf= with sensible defaults (year to date, by month). */
export function parseFilters(sp: Record<string, string | string[] | undefined>): Filters {
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const today = todayUtcMidnight();
  const asOf = parseIsoDay(s("asOf")) ?? today;
  let from = parseIsoDay(s("from")) ?? yearStart(today.getUTCFullYear());
  let to = parseIsoDay(s("to")) ?? today;
  if (from > to) [from, to] = [to, from];
  return { from, to, propertyId: s("propertyId") || undefined, by: s("by") === "year" ? "year" : "month", asOf };
}

const expenseWhere = (orgId: string, f: Pick<Filters, "from" | "to" | "propertyId">) => ({ organizationId: orgId, date: { gte: f.from, lte: f.to }, ...(f.propertyId ? { propertyId: f.propertyId } : {}) });

export async function operatingReport(orgId: string, f: Filters) {
  const [charges, expenses] = await Promise.all([
    prisma.tenantCharge.findMany({ where: { organizationId: orgId, dueDate: { gte: f.from, lte: f.to }, ...(f.propertyId ? { propertyId: f.propertyId } : {}) }, select: { type: true, dueDate: true, amountCents: true } }),
    prisma.expense.findMany({ where: expenseWhere(orgId, f), select: { category: true, date: true, amountCents: true } }),
  ]);
  return operatingStatement(charges, expenses as { category: GlCategory; date: Date; amountCents: number }[], f.from, f.to, f.by);
}

/** NOI by property for the range. */
export async function noiReport(orgId: string, f: Filters) {
  const props = await prisma.property.findMany({ where: { organizationId: orgId, ...(f.propertyId ? { id: f.propertyId } : {}) }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const rows: { propertyId: string; name: string; baseRentCents: number; otherIncomeCents: number; incomeCents: number; expensesCents: number; recoverableExpCents: number; noiCents: number; marginPct: number | null }[] = [];
  for (const p of props) {
    const s = await operatingReport(orgId, { ...f, propertyId: p.id, by: "year" });
    const recov = s.income.filter((l) => l.key !== "BASE_RENT").reduce((a, l) => a + l.totalCents, 0);
    const base = s.income.find((l) => l.key === "BASE_RENT")?.totalCents ?? 0;
    const recExp = s.expenses.filter((l) => l.key !== "NON_RECOVERABLE").reduce((a, l) => a + l.totalCents, 0);
    rows.push({ propertyId: p.id, name: p.name, baseRentCents: base, otherIncomeCents: recov, incomeCents: s.totalIncome.totalCents, expensesCents: s.totalExpenses.totalCents, recoverableExpCents: recExp, noiCents: s.noi.totalCents, marginPct: s.totalIncome.totalCents ? s.noi.totalCents / s.totalIncome.totalCents : null });
  }
  const sum = (k: "baseRentCents" | "otherIncomeCents" | "incomeCents" | "expensesCents" | "recoverableExpCents" | "noiCents") => rows.reduce((a, r) => a + r[k], 0);
  const totals = { baseRentCents: sum("baseRentCents"), otherIncomeCents: sum("otherIncomeCents"), incomeCents: sum("incomeCents"), expensesCents: sum("expensesCents"), recoverableExpCents: sum("recoverableExpCents"), noiCents: sum("noiCents") };
  return { rows, totals };
}

/**
 * Budget variance for the range (must sit within budget years; each year in the range uses its own budget).
 * Months outside the range are not counted.
 */
export async function varianceReport(orgId: string, f: Filters) {
  const y0 = f.from.getUTCFullYear();
  const y1 = f.to.getUTCFullYear();
  const lines: BudgetLineIn[] = [];
  const exps: { category: GlCategory; recoverable: boolean; amountCents: number; month0: number }[] = [];
  for (let y = y0; y <= y1; y++) {
    const m0 = y === y0 ? f.from.getUTCMonth() : 0;
    const m1 = y === y1 ? f.to.getUTCMonth() : 11;
    const budgets = await prisma.budget.findMany({ where: { organizationId: orgId, year: y, ...(f.propertyId ? { propertyId: f.propertyId } : {}) }, include: { lines: true } });
    for (const b of budgets) for (const l of b.lines) lines.push({ category: l.category as GlCategory, description: l.description, recoverable: l.recoverable, monthlyCents: l.monthlyCents.map((c, i) => (i >= m0 && i <= m1 ? c : 0)) });
    const ex = await prisma.expense.findMany({ where: expenseWhere(orgId, { from: f.from > yearStart(y) ? f.from : yearStart(y), to: f.to < yearEnd(y) ? f.to : yearEnd(y), propertyId: f.propertyId }), select: { category: true, recoverable: true, amountCents: true, date: true } });
    for (const e of ex) exps.push({ category: e.category as GlCategory, recoverable: e.recoverable, amountCents: e.amountCents, month0: e.date.getUTCMonth() });
  }
  return budgetVsActual(lines, exps, 0, 11);
}

export async function expirationsReport(orgId: string, f: Filters) {
  const rr = await rentRoll(prisma, orgId, f.asOf, f.propertyId);
  const inForce = rr.rows.filter((r) => r.lease);
  const schedule = expirationSchedule(inForce.map((r) => ({ endDate: r.lease!.endDate, sqFt: r.sqFt, baseAnnualCents: r.baseAnnualCents })), rr.totals.totalSqFt, f.asOf);
  const detail = inForce.filter((r) => r.lease!.endDate).sort((a, b) => a.lease!.endDate!.getTime() - b.lease!.endDate!.getTime());
  return { schedule, detail, rr };
}

export async function agingReport(orgId: string, f: Filters) {
  const rows = await receivables(prisma, orgId, f.asOf, f.propertyId);
  const totals = { balanceCents: 0, current: 0, d31_60: 0, d61_90: 0, d90plus: 0 };
  for (const r of rows) {
    totals.balanceCents += r.aging.balanceCents;
    for (const b of BUCKETS) totals[b] += r.aging.buckets[b];
  }
  return { rows, totals };
}

// ------------------------------------------------------------------ CSV
const esc = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
const d = (x: Date | null | undefined) => (x ? x.toISOString().slice(0, 10) : "");

export async function csvFor(report: string, orgId: string, f: Filters): Promise<{ name: string; rows: unknown[][] } | null> {
  const stamp = `${d(f.from)}_${d(f.to)}`;
  switch (report) {
    case "rent-roll": {
      const rr = await rentRoll(prisma, orgId, f.asOf, f.propertyId);
      const rows: unknown[][] = [["Property", "Suite", "Tenant", "Sq ft", "Lease start", "Lease end", "Base rent monthly", "Base rent annual", "Rent per sq ft", "CAM/NNN est. monthly", "Tax est. monthly", "Insurance est. monthly", "Security deposit", "Next escalation", "Status"]];
      for (const r of rr.rows)
        rows.push([r.propertyName, r.unitNumber, r.lease?.tenantName ?? (r.upcoming ? `VACANT (leased to ${r.upcoming.tenantName} from ${d(r.upcoming.startDate)})` : "VACANT"), r.sqFt ?? "", d(r.lease?.startDate), d(r.lease?.endDate), centsStr(r.baseMonthlyCents), centsStr(r.baseAnnualCents), r.rentPsf?.toFixed(2) ?? "", r.lease ? centsStr(r.lease.camMonthlyCents) : "", r.lease ? centsStr(r.lease.taxMonthlyCents) : "", r.lease ? centsStr(r.lease.insuranceMonthlyCents) : "", r.lease?.securityDepositCents != null ? centsStr(r.lease.securityDepositCents) : "", r.nextEscalation ? `${r.nextEscalation.date} ${r.nextEscalation.label}` : "", r.status]);
      const t = rr.totals;
      rows.push(["TOTAL", `${t.units} units`, `${t.occupiedUnits} occupied / ${t.vacantUnits} vacant`, t.totalSqFt, "", "", centsStr(t.baseMonthlyCents), centsStr(t.baseAnnualCents), t.avgRentPsf?.toFixed(2) ?? "", centsStr(t.camMonthlyCents), centsStr(t.taxMonthlyCents), centsStr(t.insuranceMonthlyCents), centsStr(t.securityDepositCents), "", `Occupancy ${(t.occupancy * 100).toFixed(1)}%; WALT ${t.waltYearsByRent?.toFixed(2) ?? "-"} yrs (rent) / ${t.waltYearsBySqFt?.toFixed(2) ?? "-"} yrs (sq ft)`]);
      return { name: `rent-roll_${d(f.asOf)}`, rows };
    }
    case "operating": {
      const s = await operatingReport(orgId, f);
      const head = ["Line", ...s.periods.map((p) => p.label), "Total"];
      const line = (l: { label: string; byPeriod: Record<string, number>; totalCents: number }) => [l.label, ...s.periods.map((p) => centsStr(l.byPeriod[p.key])), centsStr(l.totalCents)];
      return { name: `operating-statement_${stamp}`, rows: [head, ["INCOME"], ...s.income.map(line), line(s.totalIncome), ["OPERATING EXPENSES"], ...s.expenses.map(line), line(s.totalExpenses), line(s.noi)] };
    }
    case "noi": {
      const n = await noiReport(orgId, f);
      return { name: `noi_${stamp}`, rows: [["Property", "Base rent", "Recoveries & other income", "Total income", "Operating expenses", "NOI", "NOI margin"], ...n.rows.map((r) => [r.name, centsStr(r.baseRentCents), centsStr(r.otherIncomeCents), centsStr(r.incomeCents), centsStr(r.expensesCents), centsStr(r.noiCents), r.marginPct == null ? "" : (r.marginPct * 100).toFixed(1) + "%"]), ["TOTAL", centsStr(n.totals.baseRentCents), centsStr(n.totals.otherIncomeCents), centsStr(n.totals.incomeCents), centsStr(n.totals.expensesCents), centsStr(n.totals.noiCents), ""]] };
    }
    case "variance": {
      const v = await varianceReport(orgId, f);
      return { name: `budget-variance_${stamp}`, rows: [["Category", "Recoverable", "Budget", "Actual", "Variance (budget - actual)", "Variance %"], ...v.rows.map((r) => [r.label, r.recoverable ? "yes" : "no", centsStr(r.budgetCents), centsStr(r.actualCents), centsStr(r.varianceCents), r.variancePct == null ? "" : (r.variancePct * 100).toFixed(1) + "%"]), ["TOTAL", "", centsStr(v.totals.budgetCents), centsStr(v.totals.actualCents), centsStr(v.totals.varianceCents), ""]] };
    }
    case "expirations": {
      const e = await expirationsReport(orgId, f);
      return { name: `lease-expirations_${d(f.asOf)}`, rows: [["Year", "Leases", "Sq ft", "% of GLA", "Cumulative %", "Annual base rent"], ...e.schedule.map((r) => [r.label, r.count, r.sqFt, (r.pctOfGla * 100).toFixed(1) + "%", r.cumulativePct == null ? "" : (r.cumulativePct * 100).toFixed(1) + "%", centsStr(r.baseAnnualCents)]), [], ["Property", "Suite", "Tenant", "Sq ft", "Expires", "Annual base rent"], ...e.detail.map((r) => [r.propertyName, r.unitNumber, r.lease!.tenantName, r.sqFt ?? "", d(r.lease!.endDate), centsStr(r.baseAnnualCents)])] };
    }
    case "aging": {
      const a = await agingReport(orgId, f);
      return { name: `ar-aging_${d(f.asOf)}`, rows: [["Property", "Suite", "Tenant", ...BUCKETS.map((b) => BUCKET_LABELS[b]), "Balance", "Oldest (days)"], ...a.rows.filter((r) => r.aging.balanceCents !== 0).map((r) => [r.propertyName, r.unitNumber, r.tenantName, ...BUCKETS.map((b) => centsStr(r.aging.buckets[b])), centsStr(r.aging.balanceCents), r.aging.oldestDaysPastDue]), ["TOTAL", "", "", ...BUCKETS.map((b) => centsStr(a.totals[b])), centsStr(a.totals.balanceCents), ""]] };
    }
    case "expenses": {
      const ex = await prisma.expense.findMany({ where: expenseWhere(orgId, f), include: { property: { select: { name: true } }, vendor: { select: { name: true } } }, orderBy: { date: "asc" } });
      return { name: `expenses_${stamp}`, rows: [["Date", "Property", "Category", "Description", "Vendor", "Invoice", "Recoverable", "Amount", "Work order"], ...ex.map((e) => [d(e.date), e.property.name, categoryLabel(e.category), e.description, e.vendor?.name ?? "", e.invoiceNumber ?? "", e.recoverable ? "yes" : "no", centsStr(e.amountCents), e.workOrderId ?? ""])] };
    }
  }
  return null;
}
