// HVAC inventory vocabulary and small pure helpers (shared by zod, the forms, the pages and the tests).

export const HVAC_CLASSES = ["AC", "HOOD"] as const;
export type HvacClass = (typeof HVAC_CLASSES)[number];

export const HVAC_SUBTYPES = ["RTU", "SPLIT_SYSTEM", "MINI_SPLIT", "EXHAUST", "MAKE_UP_AIR"] as const;
export type HvacSubtype = (typeof HVAC_SUBTYPES)[number];

export const HVAC_STATUSES = ["ACTIVE", "NEEDS_REPAIR", "OUT_OF_SERVICE", "REMOVED"] as const;
export type HvacStatus = (typeof HVAC_STATUSES)[number];

/** The only valid class / subtype pairs. The same rule is a CHECK constraint on "HvacUnit". */
export const SUBTYPES_BY_CLASS: Record<HvacClass, readonly HvacSubtype[]> = {
  AC: ["RTU", "SPLIT_SYSTEM", "MINI_SPLIT"],
  HOOD: ["EXHAUST", "MAKE_UP_AIR"],
};

export const CLASS_LABEL: Record<HvacClass, string> = { AC: "A/C", HOOD: "Hood ventilation" };
export const SUBTYPE_LABEL: Record<HvacSubtype, string> = {
  RTU: "RTU",
  SPLIT_SYSTEM: "Split system",
  MINI_SPLIT: "Mini split",
  EXHAUST: "Exhaust",
  MAKE_UP_AIR: "Make-up air",
};
export const SUBTYPE_HINT: Record<HvacSubtype, string> = {
  RTU: "Packaged rooftop unit",
  SPLIT_SYSTEM: "Outdoor condenser + indoor air handler / furnace",
  MINI_SPLIT: "Ductless: outdoor unit + wall or ceiling head(s)",
  EXHAUST: "Exhaust fan that pulls air out through the hood",
  MAKE_UP_AIR: "Supplies replacement air for the hood exhaust",
};
export const STATUS_LABEL: Record<HvacStatus, string> = { ACTIVE: "Active", NEEDS_REPAIR: "Needs repair", OUT_OF_SERVICE: "Out of service", REMOVED: "Removed" };
export const STATUS_TONE: Record<HvacStatus, "green" | "amber" | "red" | "gray"> = { ACTIVE: "green", NEEDS_REPAIR: "amber", OUT_OF_SERVICE: "red", REMOVED: "gray" };

export const HEAT_TYPES: Record<HvacClass, readonly string[]> = {
  AC: ["Cooling only", "Electric heat", "Gas heat", "Heat pump"],
  HOOD: ["Unheated", "Electric heat", "Direct-fired gas", "Indirect-fired gas"],
};
export const HEAT_LABEL: Record<HvacClass, string> = { AC: "Heat type", HOOD: "Heat type (make-up air)" };
export const REFRIGERANTS = ["R-410A", "R-454B", "R-32", "R-22", "R-407C", "R-134a"] as const;
export const TAG_PREFIX: Record<HvacSubtype, string> = { RTU: "RTU", SPLIT_SYSTEM: "AC", MINI_SPLIT: "MS", EXHAUST: "EF", MAKE_UP_AIR: "MUA" };
export const LOCATIONS = ["Roof", "Mechanical room", "Rear of suite", "Interior ceiling", "Side of building", "Rear service yard"] as const;

export const isHvacClass = (v: unknown): v is HvacClass => (HVAC_CLASSES as readonly unknown[]).includes(v);
export const isHvacSubtype = (v: unknown): v is HvacSubtype => (HVAC_SUBTYPES as readonly unknown[]).includes(v);

/** Is `subtype` allowed for `equipmentClass`? */
export function isValidPair(equipmentClass: unknown, subtype: unknown): boolean {
  return isHvacClass(equipmentClass) && isHvacSubtype(subtype) && SUBTYPES_BY_CLASS[equipmentClass].includes(subtype);
}

/** The class a subtype belongs to (subtypes are unambiguous). */
export function classOf(subtype: HvacSubtype): HvacClass {
  return SUBTYPES_BY_CLASS.AC.includes(subtype) ? "AC" : "HOOD";
}

/** "5 tons" / "7.5 tons" / "12,000 CFM"; null when the class-specific capacity isn't recorded. */
export function capacityLabel(u: { equipmentClass: HvacClass; tonnage: number | null; cfm: number | null }): string | null {
  if (u.equipmentClass === "AC") return u.tonnage == null ? null : `${Number.isInteger(u.tonnage) ? u.tonnage : u.tonnage.toFixed(2).replace(/0$/, "")} ton${u.tonnage === 1 ? "" : "s"}`;
  return u.cfm == null ? null : `${u.cfm.toLocaleString("en-US")} CFM`;
}

/** Next free tag for a subtype, e.g. existing ["RTU-1","RTU-3"] -> "RTU-4". */
export function nextTag(subtype: HvacSubtype, existing: string[]): string {
  const prefix = TAG_PREFIX[subtype];
  const re = new RegExp(`^${prefix}-(\\d+)$`, "i");
  const max = existing.reduce((m, t) => Math.max(m, Number(re.exec(t.trim())?.[1] ?? 0)), 0);
  return `${prefix}-${max + 1}`;
}

export type WarrantyState = "none" | "expired" | "expiring" | "active";
/** Warranty is "expiring" in the last 90 days. */
export function warrantyState(expiry: Date | null | undefined, now = new Date()): WarrantyState {
  if (!expiry) return "none";
  const ms = expiry.getTime() - now.getTime();
  if (ms < 0) return "expired";
  return ms <= 90 * 86_400_000 ? "expiring" : "active";
}
