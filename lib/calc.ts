import type { Prisma } from "@prisma/client";

type Dec = Prisma.Decimal | number | string | null | undefined;

export const toNum = (v: Dec) => (v == null ? 0 : Number(v));

/**
 * Money convention: baseRent is a MONTHLY dollar amount for the whole premises. CAM, insurance,
 * taxes and repairs are computed monthly by lib/charges.ts from the property's annual budgets.
 */
export interface LeaseLike {
  startDate: Date;
  endDate: Date | null;
  baseRent: Dec;
}

export type LeaseState = "active" | "upcoming" | "expired";

export function startOfTodayUtc(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function leaseState(l: Pick<LeaseLike, "startDate" | "endDate">, now = new Date()): LeaseState {
  const today = startOfTodayUtc(now);
  if (l.startDate > today) return "upcoming";
  if (l.endDate && l.endDate < today) return "expired";
  return "active";
}

export const monthlyBase = (l: LeaseLike) => toNum(l.baseRent);

export type UnitStatus = "occupied" | "upcoming" | "vacant";

export function unitStatus(leases: Pick<LeaseLike, "startDate" | "endDate">[], now = new Date()): UnitStatus {
  const states = leases.map((l) => leaseState(l, now));
  if (states.includes("active")) return "occupied";
  if (states.includes("upcoming")) return "upcoming";
  return "vacant";
}

export interface UnitLike {
  sqFt: Dec;
  leases: LeaseLike[];
}

export interface Occupancy {
  /** 0..1 */
  ratio: number;
  basis: "sqft" | "units";
  occupied: number;
  total: number;
}

/** Occupancy by sq ft when every unit has an area, otherwise by unit count. */
export function occupancy(units: UnitLike[], now = new Date()): Occupancy {
  if (units.length === 0) return { ratio: 0, basis: "units", occupied: 0, total: 0 };
  const bySqft = units.every((u) => toNum(u.sqFt) > 0);
  const isOcc = (u: UnitLike) => unitStatus(u.leases, now) === "occupied";
  if (bySqft) {
    const total = units.reduce((s, u) => s + toNum(u.sqFt), 0);
    const occupied = units.filter(isOcc).reduce((s, u) => s + toNum(u.sqFt), 0);
    return { ratio: total ? occupied / total : 0, basis: "sqft", occupied, total };
  }
  const occupied = units.filter(isOcc).length;
  return { ratio: occupied / units.length, basis: "units", occupied, total: units.length };
}

/** Decimal -> number for props passed to client components (Decimal can't cross the boundary). */
export const numOrNull = (v: Dec) => (v == null ? null : Number(v));
