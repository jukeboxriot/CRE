import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  leaseState,
  monthlyBase,
  monthlyGross,
  monthlyNnn,
  occupancy,
  startOfTodayUtc,
  toNum,
  unitStatus,
} from "@/lib/calc";
import { readCriticalDates } from "@/lib/critical-dates";

export type PropertyWithUnits = Prisma.PropertyGetPayload<{
  include: { units: { include: { leases: true } } };
}>;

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

/** Totals over ACTIVE leases only. */
export function summarizeProperty(p: PropertyWithUnits, now = new Date()) {
  const active = p.units.flatMap((u) => u.leases).filter((l) => leaseState(l, now) === "active");
  return {
    unitCount: p.units.length,
    occupancy: occupancy(p.units, now),
    annualBaseRent: active.reduce((s, l) => s + monthlyBase(l) * 12, 0),
    annualNnn: active.reduce((s, l) => s + monthlyNnn(l) * 12, 0),
    monthlyGross: active.reduce((s, l) => s + monthlyGross(l), 0),
  };
}

export function summarizePortfolio(properties: PropertyWithUnits[], now = new Date()) {
  const today = startOfTodayUtc(now);
  const horizon = new Date(Date.UTC(today.getUTCFullYear() + 1, today.getUTCMonth(), today.getUTCDate()));
  const horizonIso = horizon.toISOString().slice(0, 10);
  const todayIso = today.toISOString().slice(0, 10);

  const allUnits = properties.flatMap((p) => p.units.map((u) => ({ ...u, property: p })));
  const activeLeases = allUnits.flatMap((u) =>
    u.leases.filter((l) => leaseState(l, now) === "active").map((l) => ({ ...l, unit: u, property: u.property })),
  );

  const unitOcc = occupancy(allUnits, now);
  const allHaveSqft = allUnits.length > 0 && allUnits.every((u) => toNum(u.sqFt) > 0);

  // Sq ft occupancy across units that have an area, even if some units lack one.
  const withSqft = allUnits.filter((u) => toNum(u.sqFt) > 0);
  const sqftTotal = withSqft.reduce((s, u) => s + toNum(u.sqFt), 0);
  const sqftOccupied = withSqft
    .filter((u) => unitStatus(u.leases, now) === "occupied")
    .reduce((s, u) => s + toNum(u.sqFt), 0);

  const expiring = activeLeases
    .filter((l) => l.endDate && l.endDate <= horizon)
    .sort((a, b) => a.endDate!.getTime() - b.endDate!.getTime());

  const criticalDates = [...allUnits.flatMap((u) => u.leases.map((l) => ({ l, u })))]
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

  return {
    propertyCount: properties.length,
    unitCount: allUnits.length,
    occupiedUnits: allUnits.filter((u) => unitStatus(u.leases, now) === "occupied").length,
    unitOccupancy: unitOcc,
    sqftOccupancy: { ratio: sqftTotal ? sqftOccupied / sqftTotal : 0, total: sqftTotal, occupied: sqftOccupied, complete: allHaveSqft },
    annualBaseRent: activeLeases.reduce((s, l) => s + monthlyBase(l) * 12, 0),
    annualNnn: activeLeases.reduce((s, l) => s + monthlyNnn(l) * 12, 0),
    expiring,
    criticalDates,
    vacant,
  };
}
