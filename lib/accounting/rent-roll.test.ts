import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRentRoll, inForce, rentRollRow, type RentRollLease, type RentRollUnit } from "./rent-roll";
import { ageReceivables, bucketFor } from "./ar";
import { budgetVsActual, copyLines, spreadAnnual } from "./budget";
import { expirationSchedule, operatingStatement, periodsBetween } from "./statements";
import { coveredDays, daysInYear, daysInYearCovered } from "./dates";
import { monthlyCharges } from "./billing";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const AS_OF = d("2026-12-04");
const L = (over: Partial<RentRollLease> = {}): RentRollLease => ({
  id: "l1",
  tenantName: "Tenant",
  leaseType: "NNN",
  startDate: d("2024-01-01"),
  endDate: d("2030-12-31"),
  baseRentMonthlyCents: 500_000,
  camMonthlyCents: 100_000,
  taxMonthlyCents: 50_000,
  insuranceMonthlyCents: 10_000,
  securityDepositCents: 1_000_000,
  criticalDates: [],
  ...over,
});
const U = (over: Partial<RentRollUnit> = {}): RentRollUnit => ({ unitId: "u", unitNumber: "100", name: null, sqFt: 2000, propertyId: "p", propertyName: "P", leases: [], ...over });

test("in force is inclusive of both ends; open-ended never ends", () => {
  assert.ok(inForce({ startDate: d("2026-12-04"), endDate: d("2026-12-04") }, AS_OF));
  assert.ok(!inForce({ startDate: d("2026-12-05"), endDate: null }, AS_OF));
  assert.ok(!inForce({ startDate: d("2020-01-01"), endDate: d("2026-12-03") }, AS_OF));
  assert.ok(inForce({ startDate: d("2020-01-01"), endDate: null }, AS_OF));
});

test("row: occupied with rent per sq ft, annual rent, next escalation after as-of", () => {
  const r = rentRollRow(
    U({ leases: [L({ criticalDates: [{ date: "2026-01-01", label: "Rent escalation 3%" }, { date: "2027-08-01", label: "Rent escalation 3%" }, { date: "2027-02-01", label: "Renewal notice" }] })] }),
    AS_OF,
  );
  assert.equal(r.status, "occupied");
  assert.equal(r.baseAnnualCents, 6_000_000);
  assert.equal(r.rentPsf, 30); // $60,000 / 2,000 sf
  assert.deepEqual(r.nextEscalation, { date: "2027-08-01", label: "Rent escalation 3%" });
  assert.ok(Math.abs(r.remainingYears! - 4.07) < 0.01);
});

test("row: expiring within 12 months, vacant with a signed future lease, expired lease = vacant", () => {
  assert.equal(rentRollRow(U({ leases: [L({ endDate: d("2027-12-04") })] }), AS_OF).status, "expiring");
  assert.equal(rentRollRow(U({ leases: [L({ endDate: d("2027-12-05") })] }), AS_OF).status, "occupied");
  const v = rentRollRow(U({ leases: [L({ endDate: d("2026-10-31") }), L({ id: "next", startDate: d("2027-01-01") })] }), AS_OF);
  assert.equal(v.status, "vacant");
  assert.equal(v.lease, null);
  assert.equal(v.upcoming?.id, "next");
  assert.equal(v.baseAnnualCents, 0);
  assert.equal(v.rentPsf, null);
});

test("as-of date selects the lease in force then (historical rent roll)", () => {
  const u = U({ leases: [L({ id: "old", tenantName: "Old", startDate: d("2020-01-01"), endDate: d("2025-06-30") }), L({ id: "new", tenantName: "New", startDate: d("2025-07-01") })] });
  assert.equal(rentRollRow(u, d("2025-01-15")).lease?.id, "old");
  assert.equal(rentRollRow(u, d("2025-07-01")).lease?.id, "new");
});

test("totals: occupancy by sq ft, WALT by rent and by sq ft, open-ended excluded from WALT", () => {
  const units = [
    U({ unitId: "a", sqFt: 6000, leases: [L({ baseRentMonthlyCents: 1_000_000, endDate: d("2028-12-03") })] }), // ~2 yrs
    U({ unitId: "b", sqFt: 2000, leases: [L({ baseRentMonthlyCents: 500_000, endDate: d("2032-12-03") })] }), // ~6 yrs
    U({ unitId: "c", sqFt: 1000, leases: [L({ baseRentMonthlyCents: 200_000, endDate: null })] }),
    U({ unitId: "d", sqFt: 1000, leases: [] }),
  ];
  const { totals: t } = buildRentRoll(units, AS_OF);
  assert.equal(t.units, 4);
  assert.equal(t.occupiedUnits, 3);
  assert.equal(t.vacantUnits, 1);
  assert.equal(t.occupancy, 0.9);
  assert.equal(t.baseAnnualCents, (1_000_000 + 500_000 + 200_000) * 12);
  assert.equal(t.securityDepositCents, 3_000_000);
  // by rent: (2 x 120k + 6 x 60k) / 180k = 3.33; by sq ft: (2 x 6000 + 6 x 2000) / 8000 = 3
  assert.ok(Math.abs(t.waltYearsByRent! - 10 / 3) < 0.01, String(t.waltYearsByRent));
  assert.ok(Math.abs(t.waltYearsBySqFt! - 3) < 0.01, String(t.waltYearsBySqFt));
  assert.equal(t.avgRentPsf, Math.round(((1_000_000 + 500_000 + 200_000) * 12) / 9000) / 100);
});

test("totals: empty roll and units without sq ft", () => {
  assert.equal(buildRentRoll([], AS_OF).totals.occupancy, 0);
  const t = buildRentRoll([U({ sqFt: null, leases: [L()] }), U({ unitId: "x", sqFt: null })], AS_OF).totals;
  assert.equal(t.occupancy, 0.5); // by unit count
  assert.equal(t.waltYearsBySqFt, null);
});

test("days covered: union of overlapping intervals, clipped to the year", () => {
  assert.equal(daysInYear(2024), 366);
  assert.equal(daysInYearCovered([{ start: d("2024-06-01"), end: null }], 2025), 365);
  assert.equal(daysInYearCovered([{ start: d("2025-10-01"), end: d("2028-01-01") }], 2025), 92);
  assert.equal(coveredDays([{ start: d("2025-01-01"), end: d("2025-01-10") }, { start: d("2025-01-05"), end: d("2025-01-20") }, { start: d("2025-02-01"), end: d("2025-02-01") }], d("2025-01-01"), d("2025-12-31")), 21);
  assert.equal(daysInYearCovered([{ start: d("2026-01-01"), end: null }], 2025), 0);
});

test("AR aging: FIFO application, credits reduce the oldest, buckets by days past due", () => {
  const charges = [
    { id: "1", dueDate: d("2026-08-01"), amountCents: 100_000, type: "BASE_RENT" },
    { id: "2", dueDate: d("2026-09-01"), amountCents: 100_000, type: "BASE_RENT" },
    { id: "3", dueDate: d("2026-10-01"), amountCents: 100_000, type: "BASE_RENT" },
    { id: "4", dueDate: d("2026-11-01"), amountCents: 100_000, type: "BASE_RENT" },
    { id: "5", dueDate: d("2026-12-01"), amountCents: 100_000, type: "BASE_RENT" },
    { id: "c", dueDate: d("2026-10-15"), amountCents: -20_000, type: "CAM_TRUE_UP" },
    { id: "future", dueDate: d("2027-01-01"), amountCents: 100_000, type: "BASE_RENT" },
  ];
  const a = ageReceivables(charges, [{ date: d("2026-08-03"), amountCents: 100_000 }, { date: d("2026-09-20"), amountCents: 50_000 }], AS_OF);
  assert.equal(a.billedCents, 480_000);
  assert.equal(a.paidCents, 150_000);
  assert.equal(a.balanceCents, 330_000);
  // Aug paid; Sep: 50k paid + 20k credit -> 30k open (94 days), Oct 100k (64 days), Nov 100k (33), Dec 100k (3)
  assert.deepEqual(a.buckets, { current: 100_000, d31_60: 100_000, d61_90: 100_000, d90plus: 30_000 });
  assert.equal(a.oldestDaysPastDue, 94);
  assert.equal(a.open.reduce((s, o) => s + o.openCents, 0), a.balanceCents);
  assert.equal(bucketFor(30), "current");
  assert.equal(bucketFor(31), "d31_60");
  assert.equal(bucketFor(91), "d90plus");
});

test("AR aging: overpayment is unapplied credit", () => {
  const a = ageReceivables([{ id: "1", dueDate: d("2026-12-01"), amountCents: 100, type: "BASE_RENT" }], [{ date: d("2026-12-01"), amountCents: 150 }], AS_OF);
  assert.equal(a.balanceCents, -50);
  assert.equal(a.unappliedCents, 50);
  assert.equal(a.open.length, 0);
});

test("budget: copy with increase, even spread, variance", () => {
  const lines = [{ category: "LANDSCAPING" as const, description: null, recoverable: true, monthlyCents: spreadAnnual(1_200_000) }];
  assert.equal(lines[0].monthlyCents.reduce((s, x) => s + x, 0), 1_200_000);
  const next = copyLines(lines, 3);
  assert.equal(next[0].monthlyCents[0], 103_000);
  const v = budgetVsActual(lines, [{ category: "LANDSCAPING", recoverable: true, amountCents: 250_000, month0: 1 }, { category: "SECURITY", recoverable: true, amountCents: 10_000, month0: 1 }, { category: "LANDSCAPING", recoverable: true, amountCents: 999, month0: 6 }], 0, 2);
  const land = v.rows.find((r) => r.category === "LANDSCAPING")!;
  assert.equal(land.budgetCents, 300_000);
  assert.equal(land.actualCents, 250_000);
  assert.equal(land.varianceCents, 50_000);
  assert.equal(v.rows.find((r) => r.category === "SECURITY")!.budgetCents, 0);
  assert.equal(v.totals.actualCents, 260_000);
});

test("operating statement by month and NOI", () => {
  const s = operatingStatement(
    [{ type: "BASE_RENT", dueDate: d("2026-01-01"), amountCents: 100_000 }, { type: "CAM", dueDate: d("2026-02-01"), amountCents: 20_000 }, { type: "BASE_RENT", dueDate: d("2027-01-01"), amountCents: 1 }],
    [{ category: "LANDSCAPING", date: d("2026-02-15"), amountCents: 30_000 }],
    d("2026-01-01"),
    d("2026-03-31"),
    "month",
  );
  assert.deepEqual(s.periods.map((p) => p.key), ["2026-01", "2026-02", "2026-03"]);
  assert.equal(s.totalIncome.totalCents, 120_000);
  assert.equal(s.noi.byPeriod["2026-02"], -10_000);
  assert.equal(s.noi.totalCents, 90_000);
  assert.deepEqual(periodsBetween(d("2025-03-01"), d("2026-02-01"), "year").map((p) => p.key), ["2025", "2026"]);
});

test("expiration schedule buckets by year with cumulative % of GLA", () => {
  const rows = expirationSchedule([{ endDate: d("2027-03-31"), sqFt: 1000, baseAnnualCents: 1 }, { endDate: d("2027-09-30"), sqFt: 1000, baseAnnualCents: 1 }, { endDate: null, sqFt: 500, baseAnnualCents: 1 }, { endDate: d("2045-01-01"), sqFt: 500, baseAnnualCents: 1 }], 4000, AS_OF, 5);
  const y27 = rows.find((r) => r.label === "2027")!;
  assert.equal(y27.count, 2);
  assert.equal(y27.pctOfGla, 0.5);
  assert.equal(rows.find((r) => r.label === "2031+")!.count, 1);
  assert.equal(rows.find((r) => r.year === 0)!.count, 1);
});

test("billing: in force on the 1st; estimates from the year's budget pools via the charge engine", () => {
  const lease = {
    startDate: d("2025-01-01"), endDate: d("2025-12-31"), baseRent: "4000", proRataOverridePct: null,
    camMethod: "PRO_RATA" as const, camFixedMonthly: null, insuranceMethod: "PRO_RATA" as const, insuranceFixedMonthly: null,
    taxMethod: "NOT_CHARGED" as const, taxFixedMonthly: null, repairMethod: "FIXED" as const, repairFixedMonthly: "125.5",
    camCapType: "NONE" as const, camCapAmount: null, camCapIncreasePct: null, camCapBaseYear: null, repairCapAnnual: null,
  };
  const property = { glaOverride: null, units: [{ sqFt: 2000 }, { sqFt: 8000 }], poolsCents: { cam: 12_000_000, insurance: 2_400_000, taxes: 6_000_000, repairs: 0 } };
  const c = monthlyCharges(lease, 2000, property, d("2025-06-01"));
  assert.deepEqual(c, [
    { type: "BASE_RENT", amountCents: 400_000 },
    { type: "CAM", amountCents: 200_000 }, // 120,000 x 20% / 12
    { type: "REPAIRS", amountCents: 12_550 },
    { type: "INSURANCE", amountCents: 40_000 },
  ]);
  assert.deepEqual(monthlyCharges(lease, 2000, property, d("2026-01-01")), []);
});
