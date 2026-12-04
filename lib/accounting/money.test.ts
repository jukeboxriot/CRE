import { test } from "node:test";
import assert from "node:assert/strict";
import { allocate, centsStr, fmtCents, mulCents, parseRatio, pctRatio, ratio, roundCents, splitEvenly, toCents } from "./money";

test("toCents is exact for classic float traps", () => {
  assert.equal(toCents("0.1"), 10);
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(toCents("1234.565"), 123457); // half-up
  assert.equal(toCents("-1234.565"), -123457); // half away from zero
  assert.equal(toCents(19.99), 1999);
  assert.equal(toCents("1e3"), 100000);
  assert.equal(toCents(null), 0);
});

test("parseRatio / pctRatio", () => {
  assert.deepEqual(parseRatio("95.5"), ratio(191, 2));
  assert.deepEqual(pctRatio("95"), ratio(19, 20));
  assert.deepEqual(pctRatio(15), ratio(3, 20));
  assert.throws(() => parseRatio("abc"));
});

test("roundCents rounds half away from zero, never -0", () => {
  assert.equal(roundCents(ratio(5, 2)), 3);
  assert.equal(roundCents(ratio(-5, 2)), -3);
  assert.equal(roundCents(ratio(49, 100)), 0);
  assert.ok(!Object.is(roundCents(ratio(-1, 100)), -0));
});

test("mulCents by a sq ft share", () => {
  // $168,000 x 3,200 / 22,400 = $24,000 exactly
  assert.equal(mulCents(16_800_000, ratio(3200, 22400)), 2_400_000);
  // 1/3 of $100.00 = $33.33
  assert.equal(mulCents(10_000, ratio(1, 3)), 3333);
});

test("splitEvenly and allocate always add back to the total", () => {
  assert.deepEqual(splitEvenly(100, 12), [9, 9, 9, 9, 8, 8, 8, 8, 8, 8, 8, 8]);
  assert.equal(splitEvenly(1_234_567, 12).reduce((s, x) => s + x, 0), 1_234_567);
  assert.equal(splitEvenly(-100, 3).reduce((s, x) => s + x, 0), -100);
  const parts = allocate(1_000_001, [3, 3, 3, 1]);
  assert.equal(parts.reduce((s, x) => s + x, 0), 1_000_001);
  assert.deepEqual(allocate(10, [0, 0]), [5, 5]);
});

test("formatting", () => {
  assert.equal(fmtCents(123456), "$1,234.56");
  assert.equal(fmtCents(-5), "-$0.05");
  assert.equal(fmtCents(-123456, { parens: true }), "($1,234.56)");
  assert.equal(fmtCents(123450, { noCents: true }), "$1,235");
  assert.equal(centsStr(-5), "-0.05");
  assert.equal(centsStr(100000), "1000.00");
});
