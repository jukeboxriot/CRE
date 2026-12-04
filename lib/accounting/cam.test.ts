import { test } from "node:test";
import assert from "node:assert/strict";
import { averageOccupancy, controllableCap, exactShare, grossUp, recoverablePools, reconcileLease, reconcileProperty, type ReconLeaseIn } from "./cam";
import { ONE, ratio, type Ratio } from "./money";
import type { GlCategory } from "./categories";

const exp = (category: GlCategory, dollars: number, recoverable = true) => ({ category, amountCents: dollars * 100, recoverable });
const pools = recoverablePools([
  exp("LANDSCAPING", 12_000),
  exp("COMMON_UTILITIES", 20_000),
  exp("SECURITY", 8_000),
  exp("REPAIRS_MAINTENANCE", 10_000),
  exp("REAL_ESTATE_TAXES", 50_000),
  exp("INSURANCE", 10_000),
  exp("NON_RECOVERABLE", 9_999),
  exp("LANDSCAPING", 1_000, false), // flagged non-recoverable
  exp("ADMIN_FEE", 5_000), // never pooled
]);
const prop = (occupancy: Ratio = ONE) => ({ year: 2025, gla: 10_000, occupancy, pools });
const lease = (over: Partial<ReconLeaseIn> = {}): ReconLeaseIn => ({
  leaseId: "L1",
  tenantName: "Tenant",
  unitSqFt: 2_000, // 20%
  proRataOverridePct: null,
  methods: { cam: "PRO_RATA", repairs: "PRO_RATA", taxes: "PRO_RATA", insurance: "PRO_RATA" },
  repairCapAnnual: null,
  occupancyFactor: ONE,
  terms: null,
  estimatesCents: { cam: 0, repairs: 0, taxes: 0, insurance: 0 },
  ...over,
});
const cat = (r: ReturnType<typeof reconcileLease>, c: GlCategory) => r.lines.find((l) => l.category === c)!;

test("pools: only recoverable categories; NON_RECOVERABLE, flagged lines and ADMIN_FEE excluded", () => {
  assert.deepEqual(
    pools.map((p) => [p.category, p.actualCents]),
    [
      ["LANDSCAPING", 1_200_000],
      ["COMMON_UTILITIES", 2_000_000],
      ["SECURITY", 800_000],
      ["REPAIRS_MAINTENANCE", 1_000_000],
      ["INSURANCE", 1_000_000],
      ["REAL_ESTATE_TAXES", 5_000_000],
    ],
  );
});

test("plain pro rata: 20% of every pool, balance = owed - estimates", () => {
  const r = reconcileLease(lease({ estimatesCents: { cam: 800_000, repairs: 200_000, taxes: 1_000_000, insurance: 150_000 } }), prop());
  assert.equal(r.share.pct, 20);
  assert.deepEqual(r.poolCents, { cam: 800_000, repairs: 200_000, taxes: 1_000_000, insurance: 200_000 });
  assert.equal(r.recoverableCents, 2_200_000);
  assert.equal(r.estimatesCents, 2_150_000);
  assert.equal(r.balanceCents, 50_000); // owes $500
});

test("share: manual override wins and is clamped; missing sq ft = 0", () => {
  assert.deepEqual(exactShare(2000, "50", 10_000).ratio, ratio(1, 2));
  assert.equal(exactShare(2000, "150", 10_000).ratio.num, 1n);
  assert.equal(exactShare(null, null, 10_000).source, "none");
  assert.deepEqual(exactShare(12_000, null, 10_000).ratio, ONE); // never above 100%
});

test("gross-up: variable categories only, only below the target occupancy", () => {
  assert.equal(grossUp(2_000_000, true, ratio(80, 100), ratio(95, 100)), 2_375_000); // 20,000 x 95/80
  assert.equal(grossUp(2_000_000, true, ratio(96, 100), ratio(95, 100)), 2_000_000);
  assert.equal(grossUp(2_000_000, false, ratio(80, 100), ratio(95, 100)), 2_000_000);
  assert.equal(grossUp(2_000_000, true, ratio(0), ratio(95, 100)), 2_000_000); // empty building: no gross-up
  const r = reconcileLease(lease({ terms: { grossUpPct: 95 } }), prop(ratio(80, 100)));
  assert.equal(cat(r, "COMMON_UTILITIES").grossedCents, 2_375_000);
  assert.equal(cat(r, "COMMON_UTILITIES").tenantCents, 475_000);
  assert.equal(cat(r, "LANDSCAPING").grossedCents, 1_200_000); // fixed cost, not grossed up
  assert.ok(r.grossUpApplied);
  const noTerms = reconcileLease(lease(), prop(ratio(80, 100)));
  assert.equal(cat(noTerms, "COMMON_UTILITIES").tenantCents, 400_000);
});

test("admin fee: % of CAM + repairs; optionally taxes and insurance", () => {
  const r = reconcileLease(lease({ terms: { adminFeePct: 15 } }), prop());
  assert.equal(r.adminFee.baseCents, 1_000_000); // CAM 8,000 + repairs 2,000
  assert.equal(r.adminFee.cents, 150_000);
  assert.equal(r.recoverableCents, 2_350_000);
  const all = reconcileLease(lease({ terms: { adminFeePct: 10, adminFeeOnTaxesInsurance: true } }), prop());
  assert.equal(all.adminFee.cents, 220_000);
});

test("exclusions per lease drop that category from the tenant's bill", () => {
  const r = reconcileLease(lease({ terms: { excludedCategories: ["SECURITY", "COMMON_UTILITIES"] } }), prop());
  assert.equal(cat(r, "SECURITY").status, "excluded");
  assert.equal(cat(r, "SECURITY").tenantCents, 0);
  assert.equal(r.poolCents.cam, 240_000); // landscaping only
});

test("pool methods: FIXED and NOT_CHARGED pools are not reconciled and not credited", () => {
  const r = reconcileLease(
    lease({
      methods: { cam: "FIXED", repairs: "PRO_RATA", taxes: "NOT_CHARGED", insurance: "PRO_RATA" },
      estimatesCents: { cam: 999_999, repairs: 100_000, taxes: 999_999, insurance: 100_000 },
    }),
    prop(),
  );
  assert.deepEqual(r.reconciledPools, ["repairs", "insurance"]);
  assert.deepEqual(r.fixedPools, ["cam"]);
  assert.equal(cat(r, "LANDSCAPING").status, "not_reconciled");
  assert.equal(r.recoverableCents, 400_000);
  assert.equal(r.estimatesCents, 200_000); // fixed CAM / taxes estimates ignored
  assert.equal(r.balanceCents, 200_000);
});

test("partial year: occupancy factor prorates shares, caps and stops", () => {
  const r = reconcileLease(lease({ occupancyFactor: ratio(92, 365) }), prop());
  // 50,000 taxes x 20% x 92/365 = 2,520.5479 -> 2,520.55
  assert.equal(cat(r, "REAL_ESTATE_TAXES").tenantCents, 252_055);
});

test("cumulative cap compounds from the base year and caps controllable only", () => {
  // controllable = landscaping 2,400 + security 1,600 + repairs 2,000 = 6,000. Utilities (uncontrollable) not capped.
  const terms = { capType: "CUMULATIVE" as const, capPct: 5, capBaseYear: 2023, capBaseAmountCents: 500_000 };
  const r = reconcileLease(lease({ terms }), prop());
  assert.equal(r.cap.controllableCents, 600_000);
  assert.equal(r.cap.limitCents, 551_250); // 5,000 x 1.05^2
  assert.equal(r.cap.reductionCents, 48_750);
  assert.equal(r.recoverableCents, 2_200_000 - 48_750);
  // under the cap: no reduction
  assert.equal(controllableCap({ ...terms, capBaseAmountCents: 700_000 }, 2025, 600_000, ONE).reductionCents, 0);
  // base year in the future / same year: no growth
  assert.equal(controllableCap({ ...terms, capBaseYear: 2025 }, 2025, 600_000, ONE).limitCents, 500_000);
});

test("non-cumulative cap grows last year's charge once; fixed amount cap", () => {
  const nc = controllableCap({ capType: "NON_CUMULATIVE", capPct: 4, priorYearControllableCents: 550_000 }, 2025, 600_000, ONE);
  assert.equal(nc.limitCents, 572_000);
  assert.equal(nc.reductionCents, 28_000);
  const fx = controllableCap({ capType: "FIXED_AMOUNT", capBaseAmountCents: 450_000 }, 2025, 600_000, ratio(1, 2));
  assert.equal(fx.limitCents, 225_000); // prorated for half a year
  assert.equal(fx.reductionCents, 375_000);
  const incomplete = controllableCap({ capType: "CUMULATIVE", capPct: 4 }, 2025, 600_000, ONE);
  assert.equal(incomplete.reductionCents, 0);
  assert.equal(incomplete.limitCents, null);
});

test("cap applies before the admin fee; lease repairs cap applies first", () => {
  const r = reconcileLease(lease({ repairCapAnnual: 1500, terms: { adminFeePct: 10, capType: "FIXED_AMOUNT", capBaseAmountCents: 500_000 } }), prop());
  assert.deepEqual(r.repairCap, { limitCents: 150_000, reductionCents: 50_000 });
  // controllable after repairs cap = 2,400 + 1,600 + 1,500 = 5,500 -> capped to 5,000
  assert.equal(r.cap.controllableCents, 550_000);
  assert.equal(r.cap.reductionCents, 50_000);
  // admin base = CAM 8,000 + repairs 1,500 - 500 = 9,000
  assert.equal(r.adminFee.cents, 90_000);
  assert.equal(r.recoverableCents, 800_000 + 150_000 - 50_000 + 1_000_000 + 200_000 + 90_000);
});

test("base year: tenant pays only its share of the increase", () => {
  const r = reconcileLease(lease({ terms: { stopType: "BASE_YEAR", baseYear: 2022, baseYearAmountCents: 9_000_000 } }), prop());
  // owes 20% x (110,000 - 90,000) = 4,000
  assert.equal(r.stop.deductionCents, 1_800_000);
  assert.equal(r.recoverableCents, 400_000);
  const below = reconcileLease(lease({ terms: { stopType: "BASE_YEAR", baseYearAmountCents: 20_000_000 } }), prop());
  assert.equal(below.recoverableCents, 0); // never negative
});

test("expense stop: $/sq ft x tenant sq ft", () => {
  const r = reconcileLease(lease({ terms: { stopType: "EXPENSE_STOP", expenseStopPsfCents: 1000 } }), prop());
  assert.equal(r.stop.deductionCents, 2_000_000); // $10 x 2,000 sf
  assert.equal(r.recoverableCents, 200_000);
});

test("property recon: totals add up and landlord absorbs the vacancy", () => {
  const leases = [lease({ leaseId: "A", unitSqFt: 6000 }), lease({ leaseId: "B", unitSqFt: 3000 })];
  const r = reconcileProperty({ year: 2025, gla: 10_000, occupancy: ratio(9, 10), expenses: [exp("LANDSCAPING", 10_000), { category: "REAL_ESTATE_TAXES", recoverable: true, amountCents: 3_333_333 }], leases });
  // A 60%, B 30% of $10,000 landscaping + $33,333.33 taxes (60% = 19,999.998 -> 20,000.00; 30% = 9,999.999 -> 10,000.00)
  assert.equal(r.leases[0].recoverableCents, 600_000 + 2_000_000);
  assert.equal(r.leases[1].recoverableCents, 300_000 + 1_000_000);
  assert.equal(r.totals.recoverableCents, r.leases[0].recoverableCents + r.leases[1].recoverableCents);
  assert.equal(r.landlordAbsorbedCents, r.totalRecoverableCents - r.totals.recoverableCents);
  assert.equal(r.occupancyPct, 90);
});

test("sum of tenant shares never exceeds the pool when GLA is fully leased (rounding)", () => {
  const thirds = [1, 2, 3].map((i) => lease({ leaseId: String(i), unitSqFt: 1 }));
  const r = reconcileProperty({ year: 2025, gla: 3, occupancy: ONE, expenses: [{ category: "LANDSCAPING", recoverable: true, amountCents: 100 }], leases: thirds });
  assert.deepEqual(r.leases.map((l) => l.recoverableCents), [33, 33, 33]);
});

test("average occupancy by sq ft-days", () => {
  // 10,000 GLA: 6,000 sf all year, 3,000 sf half the year (182 of 364-day toy year)
  assert.deepEqual(averageOccupancy([{ sqFt: 6000, occupiedDays: 364 }, { sqFt: 3000, occupiedDays: 182 }, { sqFt: 1000, occupiedDays: 0 }], 10_000, 364), ratio(3, 4));
  assert.deepEqual(averageOccupancy([], 0, 365), ratio(0));
});
