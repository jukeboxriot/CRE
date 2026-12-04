/**
 * Accounting data access shared by the app and the seed (takes the Prisma client as a parameter).
 * Money is integer cents throughout; the pure math lives in the sibling modules.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { readCriticalDates } from "../critical-dates";
import type { ChargeKey, LeaseChargeInput } from "../charges";
import { budgetPools, type GlCategory } from "./categories";
import { monthlyCharges, CHARGE_TYPE_POOL, POOL_CHARGE_TYPE } from "./billing";
import { averageOccupancy, reconcileProperty, type PropertyRecon, type ReconLeaseIn, type RecoveryTermsIn } from "./cam";
import { daysInYear, daysInYearCovered, yearEnd, yearStart, utcDay } from "./dates";
import { ratio, toCents, type Cents } from "./money";
import { buildRentRoll, type RentRollUnit } from "./rent-roll";
import { ageReceivables, type Aging } from "./ar";

type Db = PrismaClient | Prisma.TransactionClient;

export const PROPERTY_INCLUDE = {
  units: { orderBy: { unitNumber: "asc" }, include: { leases: { orderBy: { startDate: "desc" }, include: { recoveryTerms: true } } } },
} satisfies Prisma.PropertyInclude;
export type AcctProperty = Prisma.PropertyGetPayload<{ include: typeof PROPERTY_INCLUDE }>;
export type AcctLease = AcctProperty["units"][number]["leases"][number];

export const loadAcctProperties = (db: Db, organizationId: string, propertyId?: string) =>
  db.property.findMany({ where: { organizationId, ...(propertyId ? { id: propertyId } : {}) }, orderBy: { name: "asc" }, include: PROPERTY_INCLUDE });

/** Annual budgeted pools (cents) the estimates bill from: the year's Budget if any, else the property budget fields. */
export async function poolsForYear(db: Db, property: { id: string; budgetCam: unknown; budgetInsurance: unknown; budgetTaxes: unknown; budgetRepairs: unknown }, year: number) {
  const b = await db.budget.findUnique({ where: { propertyId_year: { propertyId: property.id, year } }, include: { lines: true } });
  if (b && b.lines.length) return { source: "budget" as const, pools: budgetPools(b.lines as { category: GlCategory; recoverable: boolean; monthlyCents: number[] }[]) };
  const c = (v: unknown) => toCents(v == null ? 0 : String(v));
  return { source: "property" as const, pools: { cam: c(property.budgetCam), insurance: c(property.budgetInsurance), taxes: c(property.budgetTaxes), repairs: c(property.budgetRepairs) } };
}

/**
 * Post monthly charges (rent + estimates) for every lease in force on the 1st of `period`. Idempotent:
 * a lease/type/month that already has a charge is skipped. Returns how many charges were created.
 */
export async function postMonthlyCharges(db: Db, organizationId: string, period: Date, propertyId?: string): Promise<number> {
  const props = await loadAcctProperties(db, organizationId, propertyId);
  const rows: Prisma.TenantChargeCreateManyInput[] = [];
  for (const p of props) {
    const { pools } = await poolsForYear(db, p, period.getUTCFullYear());
    const billing = { glaOverride: p.glaOverride, units: p.units, poolsCents: pools };
    for (const u of p.units)
      for (const l of u.leases)
        for (const c of monthlyCharges(l as LeaseChargeInput & typeof l, u.sqFt, billing, period))
          rows.push({ organizationId, propertyId: p.id, leaseId: l.id, type: c.type, period, dueDate: period, amountCents: c.amountCents });
  }
  if (!rows.length) return 0;
  const r = await db.tenantCharge.createMany({ data: rows, skipDuplicates: true });
  return r.count;
}

// ------------------------------------------------------------------ rent roll
export async function rentRoll(db: Db, organizationId: string, asOf: Date, propertyId?: string) {
  const props = await loadAcctProperties(db, organizationId, propertyId);
  const units: RentRollUnit[] = [];
  for (const p of props) {
    const { pools } = await poolsForYear(db, p, asOf.getUTCFullYear());
    const billing = { glaOverride: p.glaOverride, units: p.units, poolsCents: pools };
    for (const u of p.units) {
      units.push({
        unitId: u.id,
        unitNumber: u.unitNumber,
        name: u.name,
        sqFt: u.sqFt == null ? null : Number(u.sqFt),
        propertyId: p.id,
        propertyName: p.name,
        leases: u.leases.map((l) => {
          const est = monthlyCharges(l, u.sqFt, billing, asOf);
          const get = (t: string) => est.find((c) => c.type === t)?.amountCents ?? 0;
          return {
            id: l.id,
            tenantName: l.tenantName,
            leaseType: l.leaseType,
            startDate: l.startDate,
            endDate: l.endDate,
            baseRentMonthlyCents: toCents(String(l.baseRent)),
            camMonthlyCents: get("CAM") + get("REPAIRS"),
            taxMonthlyCents: get("TAXES"),
            insuranceMonthlyCents: get("INSURANCE"),
            securityDepositCents: l.securityDeposit == null ? null : toCents(String(l.securityDeposit)),
            criticalDates: readCriticalDates(l.criticalDates),
          };
        }),
      });
    }
  }
  return buildRentRoll(units, asOf);
}

// ------------------------------------------------------------------ CAM reconciliation
const termsIn = (t: AcctLease["recoveryTerms"]): RecoveryTermsIn | null =>
  t
    ? {
        grossUpPct: t.grossUpPct,
        adminFeePct: t.adminFeePct,
        adminFeeOnTaxesInsurance: t.adminFeeOnTaxesInsurance,
        stopType: t.stopType,
        baseYear: t.baseYear,
        baseYearAmountCents: t.baseYearAmountCents,
        expenseStopPsfCents: t.expenseStopPsfCents,
        capType: t.capType,
        capPct: t.capPct,
        capBaseYear: t.capBaseYear,
        capBaseAmountCents: t.capBaseAmountCents,
        priorYearControllableCents: t.priorYearControllableCents,
        excludedCategories: t.excludedCategories as GlCategory[],
      }
    : null;

export interface ReconContext {
  property: AcctProperty;
  gla: number;
  recon: PropertyRecon;
  leases: Map<string, { lease: AcctLease; unit: AcctProperty["units"][number]; occupiedDays: number }>;
}

/** Live computation of a property's reconciliation for a year from expenses, leases and billed estimates. */
export async function computeRecon(db: Db, organizationId: string, propertyId: string, year: number): Promise<ReconContext | null> {
  const [property] = await loadAcctProperties(db, organizationId, propertyId);
  if (!property) return null;
  const from = yearStart(year);
  const to = yearEnd(year);
  const expenses = await db.expense.findMany({ where: { propertyId, date: { gte: from, lte: to } }, select: { category: true, recoverable: true, amountCents: true } });
  const unitSum = property.units.reduce((s, u) => s + Number(u.sqFt ?? 0), 0);
  const gla = property.glaOverride != null && Number(property.glaOverride) > 0 ? Number(property.glaOverride) : unitSum;
  const dYear = daysInYear(year);

  const unitsOcc = property.units.map((u) => ({ sqFt: u.sqFt == null ? null : String(u.sqFt), occupiedDays: daysInYearCovered(u.leases.map((l) => ({ start: l.startDate, end: l.endDate })), year) }));
  const occupancy = averageOccupancy(unitsOcc, String(gla), dYear);

  const leaseRows = property.units.flatMap((u) => u.leases.map((l) => ({ lease: l, unit: u, occupiedDays: daysInYearCovered([{ start: l.startDate, end: l.endDate }], year) }))).filter((x) => x.occupiedDays > 0);
  const charges = await db.tenantCharge.groupBy({
    by: ["leaseId", "type"],
    where: { propertyId, leaseId: { in: leaseRows.map((x) => x.lease.id) }, period: { gte: from, lte: to }, type: { in: ["CAM", "REPAIRS", "TAXES", "INSURANCE"] } },
    _sum: { amountCents: true },
  });
  const est = (leaseId: string) => {
    const out: Record<ChargeKey, Cents> = { cam: 0, repairs: 0, taxes: 0, insurance: 0 };
    for (const c of charges) if (c.leaseId === leaseId) out[CHARGE_TYPE_POOL[c.type]!] += c._sum.amountCents ?? 0;
    return out;
  };
  const leases: ReconLeaseIn[] = leaseRows.map(({ lease: l, unit: u, occupiedDays }) => ({
    leaseId: l.id,
    tenantName: l.tenantName,
    unitSqFt: u.sqFt == null ? null : String(u.sqFt),
    proRataOverridePct: l.proRataOverridePct == null ? null : String(l.proRataOverridePct),
    methods: { cam: l.camMethod, repairs: l.repairMethod, taxes: l.taxMethod, insurance: l.insuranceMethod },
    repairCapAnnual: l.repairCapAnnual == null ? null : String(l.repairCapAnnual),
    occupancyFactor: ratio(occupiedDays, dYear),
    terms: termsIn(l.recoveryTerms),
    estimatesCents: est(l.id),
  }));
  const recon = reconcileProperty({ year, gla: String(gla), occupancy, expenses: expenses as { category: GlCategory; recoverable: boolean; amountCents: number }[], leases });
  return { property, gla, recon, leases: new Map(leaseRows.map((x) => [x.lease.id, x])) };
}

// ------------------------------------------------------------------ receivables
export interface LeaseAging {
  leaseId: string;
  tenantName: string;
  propertyId: string;
  propertyName: string;
  unitId: string;
  unitNumber: string;
  aging: Aging;
}

export async function receivables(db: Db, organizationId: string, asOf: Date, propertyId?: string): Promise<LeaseAging[]> {
  const leases = await db.lease.findMany({
    where: { property: { organizationId }, ...(propertyId ? { propertyId } : {}) },
    include: { property: { select: { id: true, name: true } }, unit: { select: { id: true, unitNumber: true } }, charges: { select: { id: true, dueDate: true, amountCents: true, type: true } }, payments: { select: { date: true, amountCents: true } } },
    orderBy: [{ property: { name: "asc" } }, { tenantName: "asc" }],
  });
  return leases
    .filter((l) => l.charges.length || l.payments.length)
    .map((l) => ({ leaseId: l.id, tenantName: l.tenantName, propertyId: l.property.id, propertyName: l.property.name, unitId: l.unit.id, unitNumber: l.unit.unitNumber, aging: ageReceivables(l.charges, l.payments, asOf) }));
}

export { POOL_CHARGE_TYPE, utcDay };
