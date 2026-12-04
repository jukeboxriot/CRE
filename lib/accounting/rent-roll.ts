/**
 * Rent roll as of a date (pure). One row per unit: the lease in force on that date, or a vacant row.
 *
 *  - In force: start <= as-of <= end (open-ended leases never end).
 *  - Status: "vacant" (no lease in force), "expiring" (in force, ends within 12 months after as-of), else "occupied".
 *    A vacant unit with a signed future lease carries it in `upcoming`.
 *  - Rent per sq ft = annual base rent / unit sq ft.
 *  - Next escalation = the first critical date after as-of whose label mentions an escalation / increase.
 *  - WALT (weighted average lease term remaining, in years) is weighted by annual base rent and by sq ft over
 *    leases in force that have an end date (open-ended leases have no term to weigh).
 */
import { addMonthsUtc, daysBetween, utcDay } from "./dates";
import type { Cents } from "./money";

export interface RentRollLease {
  id: string;
  tenantName: string;
  leaseType: string;
  startDate: Date;
  endDate: Date | null;
  baseRentMonthlyCents: Cents;
  camMonthlyCents: Cents; // CAM + repairs estimates
  taxMonthlyCents: Cents;
  insuranceMonthlyCents: Cents;
  securityDepositCents: Cents | null;
  criticalDates: { date: string; label: string }[];
}

export interface RentRollUnit {
  unitId: string;
  unitNumber: string;
  name: string | null;
  sqFt: number | null;
  propertyId: string;
  propertyName: string;
  leases: RentRollLease[];
}

export type RentRollStatus = "occupied" | "expiring" | "vacant";

export interface RentRollRow {
  unitId: string;
  unitNumber: string;
  unitName: string | null;
  propertyId: string;
  propertyName: string;
  sqFt: number | null;
  status: RentRollStatus;
  lease: RentRollLease | null;
  upcoming: RentRollLease | null;
  baseMonthlyCents: Cents;
  baseAnnualCents: Cents;
  /** Annual base rent per sq ft, in dollars (2 decimals), or null without sq ft / lease. */
  rentPsf: number | null;
  nextEscalation: { date: string; label: string } | null;
  /** Years remaining on the lease in force (null when vacant or open-ended). */
  remainingYears: number | null;
}

export interface RentRollTotals {
  units: number;
  occupiedUnits: number;
  vacantUnits: number;
  expiringUnits: number;
  totalSqFt: number;
  occupiedSqFt: number;
  /** 0..1 by sq ft (units without sq ft count by unit when no unit has an area). */
  occupancy: number;
  baseMonthlyCents: Cents;
  baseAnnualCents: Cents;
  camMonthlyCents: Cents;
  taxMonthlyCents: Cents;
  insuranceMonthlyCents: Cents;
  securityDepositCents: Cents;
  avgRentPsf: number | null;
  waltYearsByRent: number | null;
  waltYearsBySqFt: number | null;
}

const ESCALATION = /escalat|increase|bump|step[- ]?up/i;

export const inForce = (l: { startDate: Date; endDate: Date | null }, asOf: Date) =>
  utcDay(l.startDate) <= utcDay(asOf) && (l.endDate == null || utcDay(l.endDate) >= utcDay(asOf));

export function rentRollRow(u: RentRollUnit, asOf: Date): RentRollRow {
  const current = u.leases.filter((l) => inForce(l, asOf)).sort((a, b) => utcDay(b.startDate) - utcDay(a.startDate))[0] ?? null;
  const upcoming = current
    ? null
    : u.leases.filter((l) => utcDay(l.startDate) > utcDay(asOf)).sort((a, b) => utcDay(a.startDate) - utcDay(b.startDate))[0] ?? null;
  const horizon = addMonthsUtc(asOf, 12);
  let status: RentRollStatus = "vacant";
  if (current) status = current.endDate && utcDay(current.endDate) <= utcDay(horizon) ? "expiring" : "occupied";
  const baseMonthly = current?.baseRentMonthlyCents ?? 0;
  const baseAnnual = baseMonthly * 12;
  const asOfIso = asOf.toISOString().slice(0, 10);
  const nextEscalation = current
    ? current.criticalDates.filter((d) => d.date > asOfIso && ESCALATION.test(d.label)).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null
    : null;
  return {
    unitId: u.unitId,
    unitNumber: u.unitNumber,
    unitName: u.name,
    propertyId: u.propertyId,
    propertyName: u.propertyName,
    sqFt: u.sqFt,
    status,
    lease: current,
    upcoming,
    baseMonthlyCents: baseMonthly,
    baseAnnualCents: baseAnnual,
    rentPsf: current && u.sqFt && u.sqFt > 0 ? Math.round(baseAnnual / u.sqFt) / 100 : null,
    nextEscalation,
    remainingYears: current?.endDate ? Math.max(0, daysBetween(asOf, current.endDate) + 1) / 365.25 : null,
  };
}

export function rentRollTotals(rows: RentRollRow[]): RentRollTotals {
  const occupied = rows.filter((r) => r.lease);
  const allSf = rows.every((r) => (r.sqFt ?? 0) > 0);
  const totalSqFt = rows.reduce((s, r) => s + (r.sqFt ?? 0), 0);
  const occupiedSqFt = occupied.reduce((s, r) => s + (r.sqFt ?? 0), 0);
  const sum = (f: (r: RentRollRow) => number) => occupied.reduce((s, r) => s + f(r), 0);
  const withTerm = occupied.filter((r) => r.remainingYears != null);
  const wRent = withTerm.reduce((s, r) => s + r.baseAnnualCents, 0);
  const wSf = withTerm.reduce((s, r) => s + (r.sqFt ?? 0), 0);
  const psfRows = occupied.filter((r) => (r.sqFt ?? 0) > 0);
  const psfSf = psfRows.reduce((s, r) => s + (r.sqFt ?? 0), 0);
  return {
    units: rows.length,
    occupiedUnits: occupied.length,
    vacantUnits: rows.length - occupied.length,
    expiringUnits: rows.filter((r) => r.status === "expiring").length,
    totalSqFt,
    occupiedSqFt,
    occupancy: rows.length === 0 ? 0 : allSf && totalSqFt > 0 ? occupiedSqFt / totalSqFt : occupied.length / rows.length,
    baseMonthlyCents: sum((r) => r.baseMonthlyCents),
    baseAnnualCents: sum((r) => r.baseAnnualCents),
    camMonthlyCents: sum((r) => r.lease!.camMonthlyCents),
    taxMonthlyCents: sum((r) => r.lease!.taxMonthlyCents),
    insuranceMonthlyCents: sum((r) => r.lease!.insuranceMonthlyCents),
    securityDepositCents: sum((r) => r.lease!.securityDepositCents ?? 0),
    avgRentPsf: psfSf > 0 ? Math.round(psfRows.reduce((s, r) => s + r.baseAnnualCents, 0) / psfSf) / 100 : null,
    waltYearsByRent: wRent > 0 ? withTerm.reduce((s, r) => s + r.remainingYears! * r.baseAnnualCents, 0) / wRent : null,
    waltYearsBySqFt: wSf > 0 ? withTerm.reduce((s, r) => s + r.remainingYears! * (r.sqFt ?? 0), 0) / wSf : null,
  };
}

export function buildRentRoll(units: RentRollUnit[], asOf: Date) {
  const rows = units.map((u) => rentRollRow(u, asOf));
  return { asOf, rows, totals: rentRollTotals(rows) };
}
