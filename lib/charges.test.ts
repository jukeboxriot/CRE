import { test } from "node:test";
import assert from "node:assert/strict";
import { camCapAnnual, computeLeaseCharges, propertyContext, proRataShare, type LeaseChargeInput } from "./charges";

const property = (over: Partial<Parameters<typeof propertyContext>[0]> = {}) =>
  propertyContext({
    glaOverride: null,
    budgetCam: 120_000,
    budgetInsurance: 24_000,
    budgetTaxes: 60_000,
    budgetRepairs: 30_000,
    units: [{ sqFt: 2000 }, { sqFt: 18_000 }],
    ...over,
  });

const lease = (over: Partial<LeaseChargeInput> = {}): LeaseChargeInput => ({
  baseRent: 5000,
  proRataOverridePct: null,
  camMethod: "PRO_RATA",
  camFixedMonthly: null,
  insuranceMethod: "PRO_RATA",
  insuranceFixedMonthly: null,
  taxMethod: "PRO_RATA",
  taxFixedMonthly: null,
  repairMethod: "PRO_RATA",
  repairFixedMonthly: null,
  camCapType: "NONE",
  camCapAmount: null,
  camCapIncreasePct: null,
  camCapBaseYear: null,
  repairCapAnnual: null,
  ...over,
});

const NOW = new Date("2026-12-03T00:00:00Z");

test("GLA derives from unit sq ft; override wins", () => {
  assert.equal(property().gla, 20_000);
  assert.equal(property().glaSource, "units");
  assert.equal(property({ glaOverride: 25_000 }).gla, 25_000);
  assert.equal(property({ glaOverride: 25_000 }).glaSource, "override");
});

test("2,000 sf of 20,000 sf GLA = 10% -> $120k CAM pool = $1,000/mo", () => {
  const c = computeLeaseCharges(lease(), 2000, property(), NOW);
  assert.equal(c.share.ratio, 0.1);
  assert.equal(c.lines.cam.monthly, 1000);
  assert.equal(c.lines.insurance.monthly, 200); // 24,000 x 10% / 12
  assert.equal(c.lines.taxes.monthly, 500); // 60,000 x 10% / 12
  assert.equal(c.lines.repairs.monthly, 250); // 30,000 x 10% / 12
  assert.equal(c.recoveriesMonthly, 1950);
  assert.equal(c.grossMonthly, 6950);
});

test("CAM cap of $9,600/yr limits $1,000/mo to $800/mo", () => {
  const c = computeLeaseCharges(lease({ camCapType: "ANNUAL_AMOUNT", camCapAmount: 9600 }), 2000, property(), NOW);
  assert.equal(c.lines.cam.monthly, 800);
  assert.equal(c.lines.cam.uncappedMonthly, 1000);
  assert.equal(c.lines.cam.capped, true);
  assert.equal(c.capLossMonthly, 200);
  assert.equal(c.grossMonthly, 6750);
});

test("a cap above the pro rata amount does not bite", () => {
  const c = computeLeaseCharges(lease({ camCapType: "ANNUAL_AMOUNT", camCapAmount: 20_000 }), 2000, property(), NOW);
  assert.equal(c.lines.cam.monthly, 1000);
  assert.equal(c.lines.cam.capped, false);
});

test("CAM cap as % annual increase over a base year", () => {
  const l = { camCapType: "ANNUAL_INCREASE" as const, camCapAmount: 9000, camCapIncreasePct: 5, camCapBaseYear: 2024 };
  assert.equal(Math.round(camCapAnnual(l, 2024)! * 100) / 100, 9000);
  assert.equal(Math.round(camCapAnnual(l, 2026)! * 100) / 100, 9922.5); // 9000 x 1.05^2
  assert.equal(camCapAnnual(l, 2020), 9000); // never below the base
  const c = computeLeaseCharges(lease(l), 2000, property(), NOW);
  assert.equal(c.lines.cam.monthly, 826.88); // 9,922.50 / 12
});

test("repair cap applies to pro rata repairs", () => {
  const c = computeLeaseCharges(lease({ repairCapAnnual: 1200 }), 2000, property(), NOW);
  assert.equal(c.lines.repairs.monthly, 100);
  assert.equal(c.lines.repairs.uncappedMonthly, 250);
});

test("fixed amount and not-charged methods; caps ignored for fixed", () => {
  const c = computeLeaseCharges(
    lease({ insuranceMethod: "FIXED", insuranceFixedMonthly: 150, taxMethod: "NOT_CHARGED", camMethod: "FIXED", camFixedMonthly: 700, camCapType: "ANNUAL_AMOUNT", camCapAmount: 100 }),
    2000,
    property(),
    NOW,
  );
  assert.equal(c.lines.insurance.monthly, 150);
  assert.equal(c.lines.taxes.monthly, 0);
  assert.equal(c.lines.cam.monthly, 700);
  assert.equal(c.lines.cam.capped, false);
});

test("manual share override replaces sq ft share", () => {
  assert.deepEqual(proRataShare(2000, 5, property()), { ratio: 0.05, source: "override" });
  const c = computeLeaseCharges(lease({ proRataOverridePct: 5 }), 2000, property(), NOW);
  assert.equal(c.lines.cam.monthly, 500);
});

test("no budget, no sq ft or no GLA -> nothing pro rata is charged", () => {
  const noBudget = propertyContext({ glaOverride: null, budgetCam: null, budgetInsurance: null, budgetTaxes: null, budgetRepairs: null, units: [{ sqFt: 1000 }] });
  assert.equal(computeLeaseCharges(lease(), 1000, noBudget, NOW).recoveriesMonthly, 0);
  assert.equal(proRataShare(null, null, property()).source, "none");
  assert.equal(proRataShare(1000, null, propertyContext({ glaOverride: null, budgetCam: 1, budgetInsurance: 1, budgetTaxes: 1, budgetRepairs: 1, units: [] })).ratio, 0);
});

test("share never exceeds 100%", () => {
  assert.equal(proRataShare(5000, null, property({ units: [{ sqFt: 1000 }], glaOverride: 1000 })).ratio, 1);
});
