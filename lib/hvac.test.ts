import { test } from "node:test";
import assert from "node:assert/strict";
import { capacityLabel, classOf, HVAC_CLASSES, HVAC_SUBTYPES, isValidPair, nextTag, SUBTYPES_BY_CLASS, warrantyState } from "./hvac";
import { hvacUnitSchema, workOrderSchema } from "./validation";

const ok = (o: Record<string, unknown>) => hvacUnitSchema.safeParse({ tag: "RTU-1", equipmentClass: "AC", subtype: "RTU", ...o });
const errs = (o: Record<string, unknown>) => {
  const r = ok(o);
  return r.success ? {} : (r.error.flatten().fieldErrors as Record<string, string[]>);
};

test("only the five valid class / subtype pairs are accepted (exhaustive 2 x 5 matrix)", () => {
  const valid = new Set(["AC/RTU", "AC/SPLIT_SYSTEM", "AC/MINI_SPLIT", "HOOD/EXHAUST", "HOOD/MAKE_UP_AIR"]);
  for (const c of HVAC_CLASSES) for (const s of HVAC_SUBTYPES) {
    assert.equal(isValidPair(c, s), valid.has(`${c}/${s}`), `${c}/${s}`);
    assert.equal(ok({ equipmentClass: c, subtype: s }).success, valid.has(`${c}/${s}`), `zod ${c}/${s}`);
  }
  assert.equal(isValidPair("AC", "ROOFTOP"), false);
  assert.equal(isValidPair(undefined, "RTU"), false);
});

test("a mismatched subtype explains what to choose instead", () => {
  const e = errs({ equipmentClass: "HOOD", subtype: "RTU" });
  assert.match(e.subtype?.[0] ?? "", /RTU isn't a Hood ventilation type\. Choose Exhaust or Make-up air/);
  assert.match(errs({ equipmentClass: "AC", subtype: "EXHAUST" }).subtype?.[0] ?? "", /Choose RTU or Split system or Mini split/);
});

test("subtype map and classOf agree", () => {
  for (const c of HVAC_CLASSES) for (const s of SUBTYPES_BY_CLASS[c]) assert.equal(classOf(s), c);
});

test("tonnage is for A/C, CFM is for hoods, refrigerant is A/C only", () => {
  assert.equal(ok({ tonnage: "7.5", refrigerant: "R-410A" }).success, true);
  assert.equal(ok({ equipmentClass: "HOOD", subtype: "EXHAUST", cfm: "4200" }).success, true);
  assert.ok(errs({ equipmentClass: "HOOD", subtype: "EXHAUST", tonnage: "3" }).tonnage);
  assert.ok(errs({ cfm: "1000" }).cfm);
  assert.ok(errs({ equipmentClass: "HOOD", subtype: "MAKE_UP_AIR", refrigerant: "R-22" }).refrigerant);
  assert.ok(errs({ tonnage: "0" }).tonnage, "tonnage must be positive");
  assert.ok(errs({ equipmentClass: "HOOD", subtype: "EXHAUST", cfm: "12.5" }).cfm, "whole CFM only");
  const r = ok({ tonnage: "5" });
  assert.ok(r.success && r.data.tonnage === 5);
});

test("heat type must come from the class's list", () => {
  assert.equal(ok({ heatType: "Gas heat" }).success, true);
  assert.ok(errs({ heatType: "Direct-fired gas" }).heatType, "a hood heat type on an A/C unit");
  assert.equal(ok({ equipmentClass: "HOOD", subtype: "MAKE_UP_AIR", heatType: "Direct-fired gas" }).success, true);
  assert.ok(errs({ equipmentClass: "HOOD", subtype: "EXHAUST", heatType: "Heat pump" }).heatType);
});

test("tag is required and blank optional fields become undefined; status defaults to ACTIVE", () => {
  assert.ok(errs({ tag: "  " }).tag);
  const r = ok({ manufacturer: "", model: " ", notes: "" });
  assert.ok(r.success);
  if (r.success) {
    assert.equal(r.data.manufacturer, undefined);
    assert.equal(r.data.model, undefined);
    assert.equal(r.data.status, "ACTIVE");
  }
  assert.ok(errs({ status: "BROKEN" }).status);
});

test("dates: ISO only, warranty can't expire before install", () => {
  assert.equal(ok({ installDate: "2019-06-01", warrantyExpiry: "2029-06-01", lastServiceDate: "2026-10-15" }).success, true);
  assert.ok(errs({ installDate: "06/01/2019" }).installDate);
  assert.ok(errs({ installDate: "2024-01-01", warrantyExpiry: "2023-01-01" }).warrantyExpiry);
});

test("work orders accept an optional hvacUnitId", () => {
  const base = { propertyId: "p", title: "Fix" };
  const a = workOrderSchema.safeParse({ ...base, hvacUnitId: "h1" });
  const b = workOrderSchema.safeParse({ ...base, hvacUnitId: "" });
  assert.ok(a.success && a.data.hvacUnitId === "h1");
  assert.ok(b.success && b.data.hvacUnitId === undefined);
});

test("capacityLabel", () => {
  assert.equal(capacityLabel({ equipmentClass: "AC", tonnage: 7.5, cfm: null }), "7.5 tons");
  assert.equal(capacityLabel({ equipmentClass: "AC", tonnage: 5, cfm: null }), "5 tons");
  assert.equal(capacityLabel({ equipmentClass: "AC", tonnage: 1, cfm: null }), "1 ton");
  assert.equal(capacityLabel({ equipmentClass: "HOOD", tonnage: null, cfm: 12000 }), "12,000 CFM");
  assert.equal(capacityLabel({ equipmentClass: "HOOD", tonnage: null, cfm: null }), null);
});

test("nextTag fills the next number per subtype prefix", () => {
  assert.equal(nextTag("RTU", []), "RTU-1");
  assert.equal(nextTag("RTU", ["RTU-1", "RTU-3", "EF-9"]), "RTU-4");
  assert.equal(nextTag("MAKE_UP_AIR", ["MUA-2", "rtu-8"]), "MUA-3");
  assert.equal(nextTag("MINI_SPLIT", ["Custom"]), "MS-1");
});

test("warrantyState", () => {
  const now = new Date("2026-12-03T00:00:00Z");
  assert.equal(warrantyState(null, now), "none");
  assert.equal(warrantyState(new Date("2026-11-01T00:00:00Z"), now), "expired");
  assert.equal(warrantyState(new Date("2027-01-15T00:00:00Z"), now), "expiring");
  assert.equal(warrantyState(new Date("2028-01-15T00:00:00Z"), now), "active");
});
