import { CATEGORIES } from "@/lib/work-orders";

export type ItemType = "PASS_FAIL" | "TEXT" | "NUMBER" | "PHOTO";
export const ITEM_TYPES: ItemType[] = ["PASS_FAIL", "TEXT", "NUMBER", "PHOTO"];
export const ITEM_TYPE_LABEL: Record<ItemType, string> = {
  PASS_FAIL: "Pass / Fail / N/A",
  TEXT: "Text",
  NUMBER: "Number",
  PHOTO: "Photo required",
};

export const CHECKLIST_TYPES = ["MOVE_IN", "MOVE_OUT", "CONDITION", "PREVENTIVE_MAINTENANCE", "COMPLIANCE", "CUSTOM"] as const;
export type ChecklistKind = (typeof CHECKLIST_TYPES)[number];
export const CHECKLIST_TYPE_LABEL: Record<ChecklistKind, string> = {
  MOVE_IN: "Move-in",
  MOVE_OUT: "Move-out",
  CONDITION: "Condition / inspection",
  PREVENTIVE_MAINTENANCE: "Preventive maintenance",
  COMPLIANCE: "Compliance",
  CUSTOM: "Custom",
};

export type ItemState = {
  itemType: ItemType;
  requiresPhoto: boolean;
  status: string | null;
  textValue: string | null;
  numberValue: number | null;
  numberMin: number | null;
  numberMax: number | null;
  photoCount: number;
};

/** A reading outside the template's min/max (either bound may be missing). */
export function numberOutOfRange(value: number | null, min: number | null, max: number | null): boolean {
  if (value === null || Number.isNaN(value)) return false;
  return (min !== null && value < min) || (max !== null && value > max);
}

/** An item counts as a finding: PASS_FAIL marked fail, or a NUMBER reading outside its range. */
export function isFailed(i: ItemState): boolean {
  if (i.itemType === "PASS_FAIL") return i.status === "fail";
  if (i.itemType === "NUMBER") return numberOutOfRange(i.numberValue, i.numberMin, i.numberMax);
  return false;
}

/** Has the inspector given the item's primary answer? */
export function isAnswered(i: ItemState): boolean {
  switch (i.itemType) {
    case "PASS_FAIL":
      return i.status === "pass" || i.status === "fail" || i.status === "na";
    case "TEXT":
      return !!i.textValue && i.textValue.trim() !== "";
    case "NUMBER":
      return i.numberValue !== null && !Number.isNaN(i.numberValue);
    case "PHOTO":
      return i.photoCount >= 1;
  }
}

export const photoNeeded = (i: ItemState) => (i.itemType === "PHOTO" || i.requiresPhoto) && i.photoCount < 1;

/** Fully done: answered, and the photo requirement (if any) is met. */
export function isItemComplete(i: ItemState): boolean {
  return isAnswered(i) && !photoNeeded(i);
}

export function progress(items: ItemState[]) {
  const total = items.length;
  const done = items.filter(isItemComplete).length;
  return { total, done, failed: items.filter(isFailed).length, pct: total ? Math.round((done / total) * 100) : 0 };
}

/** Why a checklist can't be completed yet. Empty = ready. */
export function completionBlockers(items: (ItemState & { description: string })[]): string[] {
  const out: string[] = [];
  items.forEach((i, n) => {
    if (!isAnswered(i)) out.push(`#${n + 1} ${i.description}: not answered`);
    else if (photoNeeded(i)) out.push(`#${n + 1} ${i.description}: photo required`);
  });
  return out;
}

export function statusLabel(c: { completedAt: Date | null }, p: { done: number }) {
  return c.completedAt ? "Completed" : p.done === 0 ? "Not started" : "In progress";
}

const CATEGORY_HINTS: [RegExp, string][] = [
  [/hood|exhaust|duct|grease (duct|filter)|ansul/i, "Kitchen Exhaust / Hood"],
  [/walk-?in|cooler|freezer|refrigerat|ice machine/i, "Refrigeration"],
  [/hvac|rtu|rooftop unit|air condition|thermostat|furnace|heat pump/i, "HVAC"],
  [/roof|leak|flashing|parapet/i, "Roofing"],
  [/plumb|drain|grease trap|sink|toilet|water heater|faucet|pipe/i, "Plumbing"],
  [/electric|light|outlet|panel|breaker|gfci|sign/i, "Electrical"],
  [/landscap|irrigation|planter|turf|tree/i, "Landscaping"],
  [/parking|asphalt|pothole|paving|striping|sidewalk|curb/i, "Paving / Parking Lot"],
  [/glass|storefront|door|window/i, "Glass / Storefront"],
  [/fire|extinguisher|alarm|sprinkler|exit/i, "Fire Safety"],
];

/** Best-guess work order category from an item description (always one of CATEGORIES). */
export function guessCategory(text: string): string {
  const hit = CATEGORY_HINTS.find(([re]) => re.test(text));
  return hit && CATEGORIES.includes(hit[1]) ? hit[1] : "General";
}

export type SpawnSource = {
  description: string;
  itemType: ItemType;
  notes: string | null;
  numberValue: number | null;
  numberUnit: string | null;
  numberMin: number | null;
  numberMax: number | null;
};

/** Prefill for "create work order" from a failed checklist item. */
export function workOrderFromItem(item: SpawnSource, checklistName: string, where: { property: string; unit?: string | null }) {
  const title = `Failed inspection: ${item.description}`.slice(0, 160);
  const lines = [`Found during "${checklistName}" at ${where.property}${where.unit ? `, ${where.unit}` : ""}.`, "", item.description];
  if (item.itemType === "NUMBER" && item.numberValue !== null) {
    const u = item.numberUnit ? ` ${item.numberUnit}` : "";
    const range = [item.numberMin !== null ? `min ${item.numberMin}${u}` : "", item.numberMax !== null ? `max ${item.numberMax}${u}` : ""].filter(Boolean).join(", ");
    lines.push("", `Reading: ${item.numberValue}${u}${range ? ` (allowed: ${range})` : ""}`);
  }
  if (item.notes?.trim()) lines.push("", `Inspector notes: ${item.notes.trim()}`);
  return { title, description: lines.join("\n"), category: guessCategory(item.description) };
}
