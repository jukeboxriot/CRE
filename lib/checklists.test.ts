import { test } from "node:test";
import assert from "node:assert/strict";
import {
  completionBlockers,
  guessCategory,
  isAnswered,
  isFailed,
  isItemComplete,
  numberOutOfRange,
  progress,
  statusLabel,
  workOrderFromItem,
  type ItemState,
} from "./checklists";
import { CATEGORIES } from "./work-orders";

const item = (o: Partial<ItemState> = {}): ItemState => ({
  itemType: "PASS_FAIL",
  requiresPhoto: false,
  status: null,
  textValue: null,
  numberValue: null,
  numberMin: null,
  numberMax: null,
  photoCount: 0,
  ...o,
});

test("numberOutOfRange handles one-sided and missing bounds", () => {
  assert.equal(numberOutOfRange(38, 33, 41), false);
  assert.equal(numberOutOfRange(45, 33, 41), true);
  assert.equal(numberOutOfRange(30, 33, 41), true);
  assert.equal(numberOutOfRange(41, 33, 41), false, "bounds are inclusive");
  assert.equal(numberOutOfRange(99, null, null), false);
  assert.equal(numberOutOfRange(30, null, 25), true);
  assert.equal(numberOutOfRange(null, 1, 2), false);
});

test("isAnswered per item type", () => {
  assert.equal(isAnswered(item()), false);
  for (const s of ["pass", "fail", "na"]) assert.equal(isAnswered(item({ status: s })), true);
  assert.equal(isAnswered(item({ status: "maybe" })), false);
  assert.equal(isAnswered(item({ itemType: "TEXT", textValue: "  " })), false);
  assert.equal(isAnswered(item({ itemType: "TEXT", textValue: "ok" })), true);
  assert.equal(isAnswered(item({ itemType: "NUMBER", numberValue: 0 })), true, "0 is a valid reading");
  assert.equal(isAnswered(item({ itemType: "NUMBER" })), false);
  assert.equal(isAnswered(item({ itemType: "PHOTO" })), false);
  assert.equal(isAnswered(item({ itemType: "PHOTO", photoCount: 1 })), true);
});

test("a requiresPhoto item is only complete once it has a photo", () => {
  assert.equal(isItemComplete(item({ status: "pass", requiresPhoto: true })), false);
  assert.equal(isItemComplete(item({ status: "pass", requiresPhoto: true, photoCount: 2 })), true);
  assert.equal(isItemComplete(item({ status: "pass" })), true);
});

test("isFailed: fail status or an out-of-range number only", () => {
  assert.equal(isFailed(item({ status: "fail" })), true);
  assert.equal(isFailed(item({ status: "pass" })), false);
  assert.equal(isFailed(item({ itemType: "NUMBER", numberValue: 50, numberMax: 25 })), true);
  assert.equal(isFailed(item({ itemType: "NUMBER", numberValue: 10, numberMax: 25 })), false);
  assert.equal(isFailed(item({ itemType: "TEXT", textValue: "fail" })), false);
});

test("progress counts completed and failed items", () => {
  const p = progress([item({ status: "pass" }), item({ status: "fail" }), item(), item({ status: "pass", requiresPhoto: true })]);
  assert.deepEqual(p, { total: 4, done: 2, failed: 1, pct: 50 });
  assert.deepEqual(progress([]), { total: 0, done: 0, failed: 0, pct: 0 });
});

test("completionBlockers lists unanswered items and missing photos", () => {
  const b = completionBlockers([
    { ...item({ status: "pass" }), description: "Roof drains" },
    { ...item(), description: "Parking lights" },
    { ...item({ status: "pass", requiresPhoto: true }), description: "Hood tag" },
  ]);
  assert.deepEqual(b, ["#2 Parking lights: not answered", "#3 Hood tag: photo required"]);
  assert.deepEqual(completionBlockers([{ ...item({ status: "na" }), description: "x" }]), []);
});

test("statusLabel", () => {
  assert.equal(statusLabel({ completedAt: new Date() }, { done: 3 }), "Completed");
  assert.equal(statusLabel({ completedAt: null }, { done: 0 }), "Not started");
  assert.equal(statusLabel({ completedAt: null }, { done: 2 }), "In progress");
});

test("guessCategory always returns a known work order category", () => {
  assert.equal(guessCategory("Hood filters clean and in place"), "Kitchen Exhaust / Hood");
  assert.equal(guessCategory("Walk-in cooler holds 33-41°F"), "Refrigeration");
  assert.equal(guessCategory("Grease trap level"), "Plumbing");
  assert.equal(guessCategory("Parking lot lighting operational"), "Electrical");
  assert.equal(guessCategory("Roof drains clear of debris"), "Roofing");
  assert.equal(guessCategory("Fire extinguisher tags current"), "Fire Safety");
  assert.equal(guessCategory("Something unrelated"), "General");
  for (const t of ["hood", "cooler", "hvac", "roof", "plumbing", "light", "turf", "pothole", "glass", "fire", "zzz"]) assert.ok(CATEGORIES.includes(guessCategory(t)));
});

test("workOrderFromItem builds a title, description with reading and notes", () => {
  const w = workOrderFromItem(
    { description: "Grease trap fill level", itemType: "NUMBER", notes: "Smells strongly", numberValue: 38, numberUnit: "%", numberMin: null, numberMax: 25 },
    "Restaurant checks — Riverwalk",
    { property: "Riverwalk Dining Pavilion", unit: "Suite B" },
  );
  assert.equal(w.title, "Failed inspection: Grease trap fill level");
  assert.equal(w.category, "Plumbing");
  assert.match(w.description, /Riverwalk Dining Pavilion, Suite B/);
  assert.match(w.description, /Reading: 38 % \(allowed: max 25 %\)/);
  assert.match(w.description, /Inspector notes: Smells strongly/);
  const long = workOrderFromItem({ description: "x".repeat(300), itemType: "PASS_FAIL", notes: null, numberValue: null, numberUnit: null, numberMin: null, numberMax: null }, "c", { property: "p" });
  assert.equal(long.title.length, 160);
});
