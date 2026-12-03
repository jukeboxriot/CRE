import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { leaseState, occupancy, startOfTodayUtc, toNum, unitStatus } from "@/lib/calc";
import { CHARGE_KEYS, CHARGE_LABELS, computeLeaseCharges, propertyContext, type ChargeKey, type LeaseCharges, type PropertyCtx } from "@/lib/charges";
import { readCriticalDates } from "@/lib/critical-dates";

export type PropertyWithUnits = Prisma.PropertyGetPayload<{
  include: { units: { include: { leases: true } } };
}>;
type UnitWithLeases = PropertyWithUnits["units"][number];
type LeaseRow = UnitWithLeases["leases"][number];

export async function loadProperties(organizationId: string, q?: string): Promise<PropertyWithUnits[]> {
  const term = q?.trim();
  const where: Prisma.PropertyWhereInput = { organizationId };
  if (term) {
    const contains = { contains: term, mode: "insensitive" as const };
    where.OR = [
      { name: contains },
      { address: contains },
      { city: contains },
      { state: contains },
      { zip: contains },
      { units: { some: { leases: { some: { tenantName: contains } } } } },
    ];
  }
  return prisma.property.findMany({
    where,
    orderBy: { name: "asc" },
    include: { units: { orderBy: { unitNumber: "asc" }, include: { leases: { orderBy: { startDate: "desc" } } } } },
  });
}

export const chargeContext = (p: PropertyWithUnits): PropertyCtx => propertyContext(p);

export const chargesFor = (lease: LeaseRow, unit: { sqFt: Prisma.Decimal | null }, ctx: PropertyCtx, now = new Date()): LeaseCharges =>
  computeLeaseCharges(lease, unit.sqFt, ctx, now);

export interface RecoveryReport {
  ctx: PropertyCtx;
  /** Annual budgeted operating expenses. */
  expensesAnnual: number;
  /** Annual amount billed to tenants on ACTIVE leases. */
  recoveredAnnual: number;
  unrecoveredAnnual: number;
  /** Unrecovered because units without an active lease carry no share (sq ft share x total budget). */
  vacancyLossAnnual: number;
  /** Unrecovered because of CAM / repair caps. */
  capLossAnnual: number;
  /** Everything else: fixed amounts, not-charged items, share overrides, GLA override, missing sq ft. Can be negative. */
  otherAnnual: number;
  byCategory: { key: ChargeKey; label: string; budget: number; recovered: number }[];
}

/** Totals over ACTIVE leases only. */
export function summarizeProperty(p: PropertyWithUnits, now = new Date()) {
  const ctx = chargeContext(p);
  const rows = p.units.flatMap((u) =>
    u.leases.filter((l) => leaseState(l, now) === "active").map((l) => ({ lease: l, unit: u, charges: chargesFor(l, u, ctx, now) })),
  );
  const sum = (f: (c: LeaseCharges) => number) => rows.reduce((s, r) => s + f(r.charges), 0);

  const byCategory = CHARGE_KEYS.map((key) => ({
    key,
    label: CHARGE_LABELS[key],
    budget: ctx.budgets[key],
    recovered: sum((c) => c.lines[key].monthly) * 12,
  }));
  const recoveredAnnual = byCategory.reduce((s, c) => s + c.recovered, 0);
  const vacantSqFt = p.units.filter((u) => unitStatus(u.leases, now) !== "occupied").reduce((s, u) => s + toNum(u.sqFt), 0);
  const vacancyLossAnnual = ctx.gla > 0 ? ctx.budgetTotal * Math.min(1, vacantSqFt / ctx.gla) : 0;
  const capLossAnnual = sum((c) => c.capLossMonthly) * 12;
  const unrecoveredAnnual = ctx.budgetTotal - recoveredAnnual;

  const recovery: RecoveryReport = {
    ctx,
    expensesAnnual: ctx.budgetTotal,
    recoveredAnnual,
    unrecoveredAnnual,
    vacancyLossAnnual,
    capLossAnnual,
    otherAnnual: unrecoveredAnnual - vacancyLossAnnual - capLossAnnual,
    byCategory,
  };

  return {
    unitCount: p.units.length,
    occupancy: occupancy(p.units, now),
    annualBaseRent: sum((c) => c.base) * 12,
    annualNnn: recoveredAnnual,
    monthlyGross: sum((c) => c.grossMonthly),
    recovery,
  };
}

export function summarizePortfolio(properties: PropertyWithUnits[], now = new Date()) {
  const today = startOfTodayUtc(now);
  const horizon = new Date(Date.UTC(today.getUTCFullYear() + 1, today.getUTCMonth(), today.getUTCDate()));
  const horizonIso = horizon.toISOString().slice(0, 10);
  const todayIso = today.toISOString().slice(0, 10);

  const perProperty = properties.map((p) => ({ property: p, summary: summarizeProperty(p, now), ctx: chargeContext(p) }));
  const ctxById = new Map(perProperty.map((x) => [x.property.id, x.ctx]));

  const allUnits = properties.flatMap((p) => p.units.map((u) => ({ ...u, property: p })));
  const activeLeases = allUnits.flatMap((u) =>
    u.leases
      .filter((l) => leaseState(l, now) === "active")
      .map((l) => ({ ...l, unit: u, property: u.property, charges: chargesFor(l, u, ctxById.get(u.property.id)!, now) })),
  );

  const unitOcc = occupancy(allUnits, now);
  const allHaveSqft = allUnits.length > 0 && allUnits.every((u) => toNum(u.sqFt) > 0);
  const withSqft = allUnits.filter((u) => toNum(u.sqFt) > 0);
  const sqftTotal = withSqft.reduce((s, u) => s + toNum(u.sqFt), 0);
  const sqftOccupied = withSqft.filter((u) => unitStatus(u.leases, now) === "occupied").reduce((s, u) => s + toNum(u.sqFt), 0);

  const expiring = activeLeases
    .filter((l) => l.endDate && l.endDate <= horizon)
    .sort((a, b) => a.endDate!.getTime() - b.endDate!.getTime());

  const criticalDates = allUnits
    .flatMap((u) => u.leases.map((l) => ({ l, u })))
    .filter(({ l }) => leaseState(l, now) !== "expired")
    .flatMap(({ l, u }) =>
      readCriticalDates(l.criticalDates)
        .filter((d) => d.date >= todayIso && d.date <= horizonIso)
        .map((d) => ({ ...d, lease: l, unit: u, property: u.property })),
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  const vacant = allUnits
    .filter((u) => unitStatus(u.leases, now) !== "occupied")
    .map((u) => ({ unit: u, property: u.property, status: unitStatus(u.leases, now) }));

  const expensesAnnual = perProperty.reduce((s, x) => s + x.summary.recovery.expensesAnnual, 0);
  const annualNnn = perProperty.reduce((s, x) => s + x.summary.annualNnn, 0);

  return {
    propertyCount: properties.length,
    unitCount: allUnits.length,
    occupiedUnits: allUnits.filter((u) => unitStatus(u.leases, now) === "occupied").length,
    unitOccupancy: unitOcc,
    sqftOccupancy: { ratio: sqftTotal ? sqftOccupied / sqftTotal : 0, total: sqftTotal, occupied: sqftOccupied, complete: allHaveSqft },
    annualBaseRent: perProperty.reduce((s, x) => s + x.summary.annualBaseRent, 0),
    annualNnn,
    expensesAnnual,
    unrecoveredAnnual: expensesAnnual - annualNnn,
    perProperty,
    expiring,
    criticalDates,
    vacant,
  };
}
