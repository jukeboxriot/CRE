/**
 * GL categories and how each one recovers from tenants.
 *
 *  pool          which lease charge it is billed / reconciled through (lib/charges.ts ChargeKey), or null
 *  controllable  subject to CAM caps (taxes, insurance, utilities and snow removal are uncontrollable)
 *  variable      varies with occupancy, so it is grossed up when a lease allows gross-up
 *
 * ADMIN_FEE is budgeted like any CAM line (so estimates include it), but in a reconciliation the admin fee is
 * computed from each lease's admin fee %, so ADMIN_FEE *expenses* never enter the recoverable pool.
 */
import type { ChargeKey } from "@/lib/charges";

export const GL_CATEGORIES = [
  "LANDSCAPING",
  "SNOW_REMOVAL",
  "PARKING_LOT",
  "COMMON_UTILITIES",
  "SECURITY",
  "JANITORIAL",
  "REPAIRS_MAINTENANCE",
  "INSURANCE",
  "REAL_ESTATE_TAXES",
  "MANAGEMENT_FEE",
  "ADMIN_FEE",
  "NON_RECOVERABLE",
] as const;
export type GlCategory = (typeof GL_CATEGORIES)[number];

export interface CategoryInfo {
  label: string;
  pool: ChargeKey | null;
  controllable: boolean;
  variable: boolean;
  /** Default for the recoverable flag on new budget lines / expenses. */
  recoverable: boolean;
}

export const CATEGORY: Record<GlCategory, CategoryInfo> = {
  LANDSCAPING: { label: "Landscaping", pool: "cam", controllable: true, variable: false, recoverable: true },
  SNOW_REMOVAL: { label: "Snow & ice removal", pool: "cam", controllable: false, variable: false, recoverable: true },
  PARKING_LOT: { label: "Parking lot (sweeping, striping, lighting)", pool: "cam", controllable: true, variable: false, recoverable: true },
  COMMON_UTILITIES: { label: "Common-area utilities", pool: "cam", controllable: false, variable: true, recoverable: true },
  SECURITY: { label: "Security", pool: "cam", controllable: true, variable: false, recoverable: true },
  JANITORIAL: { label: "Janitorial & trash", pool: "cam", controllable: true, variable: true, recoverable: true },
  REPAIRS_MAINTENANCE: { label: "Repairs & maintenance", pool: "repairs", controllable: true, variable: false, recoverable: true },
  INSURANCE: { label: "Insurance", pool: "insurance", controllable: false, variable: false, recoverable: true },
  REAL_ESTATE_TAXES: { label: "Real estate taxes", pool: "taxes", controllable: false, variable: false, recoverable: true },
  MANAGEMENT_FEE: { label: "Management fee", pool: "cam", controllable: true, variable: true, recoverable: true },
  ADMIN_FEE: { label: "Admin fee", pool: "cam", controllable: true, variable: false, recoverable: true },
  NON_RECOVERABLE: { label: "Non-recoverable (owner)", pool: null, controllable: false, variable: false, recoverable: false },
};

export const categoryLabel = (c: string) => CATEGORY[c as GlCategory]?.label ?? c;
export const isGlCategory = (c: string): c is GlCategory => (GL_CATEGORIES as readonly string[]).includes(c);

/** Pool a budget line / expense recovers through, honoring its own recoverable flag. */
export const poolOf = (category: GlCategory, recoverable: boolean): ChargeKey | null => (recoverable ? CATEGORY[category].pool : null);

/** Sum budget lines into the annual budgets the lease charge engine bills estimates from (cents). */
export function budgetPools(lines: { category: GlCategory; recoverable: boolean; monthlyCents: number[] }[]): Record<ChargeKey, number> {
  const out: Record<ChargeKey, number> = { cam: 0, insurance: 0, taxes: 0, repairs: 0 };
  for (const l of lines) {
    const p = poolOf(l.category, l.recoverable);
    if (p) out[p] += l.monthlyCents.reduce((s, x) => s + x, 0);
  }
  return out;
}
