/**
 * Lease charge engine (pure functions, no DB access).
 *
 * Everything is billed MONTHLY. Property operating-expense budgets are ANNUAL dollar amounts.
 *
 * Rules
 *  - GLA = property GLA override if set, otherwise the sum of the property's unit sq ft.
 *  - Pro rata share = lease manual override % if set, otherwise unit sq ft / GLA (never above 100%).
 *  - Each of CAM, insurance, taxes and repairs has a method:
 *      PRO_RATA      annual budget x share / 12 (the default)
 *      FIXED         the lease's fixed monthly amount
 *      NOT_CHARGED   0
 *  - Caps apply to PRO_RATA only (a FIXED amount is already a negotiated number):
 *      CAM:     ANNUAL_AMOUNT   -> annual CAM charge limited to a dollar amount
 *               ANNUAL_INCREASE -> limit = base-year annual CAM x (1 + pct)^(year - baseYear)
 *      Repairs: annual dollar cap
 *    The capped annual amount is divided by 12.
 *  - Gross monthly = base rent + CAM + insurance + taxes + repairs.
 */
import type { Prisma } from "@prisma/client";

type Dec = Prisma.Decimal | number | string | null | undefined;
const n = (v: Dec) => (v == null ? 0 : Number(v));
const has = (v: Dec) => v != null && !Number.isNaN(Number(v));
const cents = (x: number) => Math.round(x * 100) / 100;

export type ChargeKey = "cam" | "insurance" | "taxes" | "repairs";
export type Method = "PRO_RATA" | "FIXED" | "NOT_CHARGED";
export type CapType = "NONE" | "ANNUAL_AMOUNT" | "ANNUAL_INCREASE";

export const CHARGE_LABELS: Record<ChargeKey, string> = {
  cam: "CAM",
  insurance: "Insurance",
  taxes: "Real estate taxes",
  repairs: "Repairs & maintenance",
};
export const CHARGE_KEYS: ChargeKey[] = ["cam", "insurance", "taxes", "repairs"];

// ------------------------------------------------------------------ property
export interface PropertyChargeInput {
  glaOverride: Dec;
  budgetCam: Dec;
  budgetInsurance: Dec;
  budgetTaxes: Dec;
  budgetRepairs: Dec;
  units: { sqFt: Dec }[];
}

export interface PropertyCtx {
  gla: number;
  glaSource: "override" | "units";
  unitSqFtTotal: number;
  /** Annual budgeted operating expenses. */
  budgets: Record<ChargeKey, number>;
  budgetTotal: number;
}

export function propertyContext(p: PropertyChargeInput): PropertyCtx {
  const unitSqFtTotal = p.units.reduce((s, u) => s + n(u.sqFt), 0);
  const override = has(p.glaOverride) && n(p.glaOverride) > 0;
  const budgets = {
    cam: n(p.budgetCam),
    insurance: n(p.budgetInsurance),
    taxes: n(p.budgetTaxes),
    repairs: n(p.budgetRepairs),
  };
  return {
    gla: override ? n(p.glaOverride) : unitSqFtTotal,
    glaSource: override ? "override" : "units",
    unitSqFtTotal,
    budgets,
    budgetTotal: budgets.cam + budgets.insurance + budgets.taxes + budgets.repairs,
  };
}

// --------------------------------------------------------------------- lease
export interface LeaseChargeInput {
  baseRent: Dec;
  proRataOverridePct: Dec;
  camMethod: Method;
  camFixedMonthly: Dec;
  insuranceMethod: Method;
  insuranceFixedMonthly: Dec;
  taxMethod: Method;
  taxFixedMonthly: Dec;
  repairMethod: Method;
  repairFixedMonthly: Dec;
  camCapType: CapType;
  camCapAmount: Dec;
  camCapIncreasePct: Dec;
  camCapBaseYear: number | null;
  repairCapAnnual: Dec;
}

export interface Share {
  ratio: number;
  source: "override" | "sqft" | "none";
}

export function proRataShare(unitSqFt: Dec, overridePct: Dec, ctx: PropertyCtx): Share {
  if (has(overridePct)) return { ratio: Math.min(1, Math.max(0, n(overridePct) / 100)), source: "override" };
  if (n(unitSqFt) > 0 && ctx.gla > 0) return { ratio: Math.min(1, n(unitSqFt) / ctx.gla), source: "sqft" };
  return { ratio: 0, source: "none" };
}

/** Annual CAM cap in force for `year`, or null when the lease has none. */
export function camCapAnnual(l: Pick<LeaseChargeInput, "camCapType" | "camCapAmount" | "camCapIncreasePct" | "camCapBaseYear">, year: number): number | null {
  if (l.camCapType === "ANNUAL_AMOUNT") return has(l.camCapAmount) ? n(l.camCapAmount) : null;
  if (l.camCapType === "ANNUAL_INCREASE") {
    if (!has(l.camCapAmount) || !has(l.camCapIncreasePct) || l.camCapBaseYear == null) return null;
    const years = Math.max(0, year - l.camCapBaseYear);
    return n(l.camCapAmount) * Math.pow(1 + n(l.camCapIncreasePct) / 100, years);
  }
  return null;
}

export interface ChargeLine {
  key: ChargeKey;
  label: string;
  method: Method;
  /** What is billed per month after caps. */
  monthly: number;
  /** Pro rata amount per month before any cap (equals `monthly` when there is no cap). */
  uncappedMonthly: number;
  /** Annual cap in force (pro rata lines only). */
  capAnnual: number | null;
  capped: boolean;
  /** The property's annual budget for this category. */
  annualBudget: number;
}

export interface LeaseCharges {
  share: Share;
  base: number;
  lines: Record<ChargeKey, ChargeLine>;
  /** CAM + insurance + taxes + repairs, per month. */
  recoveriesMonthly: number;
  /** Base rent + recoveries, per month. */
  grossMonthly: number;
  /** Monthly amount the landlord gives up because of caps. */
  capLossMonthly: number;
}

export function computeLeaseCharges(
  lease: LeaseChargeInput,
  unitSqFt: Dec,
  ctx: PropertyCtx,
  now = new Date(),
): LeaseCharges {
  const share = proRataShare(unitSqFt, lease.proRataOverridePct, ctx);
  const year = now.getUTCFullYear();

  const build = (key: ChargeKey, method: Method, fixed: Dec, capAnnual: number | null): ChargeLine => {
    const annualBudget = ctx.budgets[key];
    let uncapped = 0;
    let monthly = 0;
    let cap: number | null = null;
    if (method === "FIXED") {
      uncapped = monthly = n(fixed);
    } else if (method === "PRO_RATA") {
      uncapped = (annualBudget * share.ratio) / 12;
      cap = capAnnual;
      monthly = cap != null ? Math.min(uncapped, cap / 12) : uncapped;
    }
    return {
      key,
      label: CHARGE_LABELS[key],
      method,
      monthly: cents(monthly),
      uncappedMonthly: cents(uncapped),
      capAnnual: cap,
      capped: cap != null && uncapped > cap / 12 + 0.005,
      annualBudget,
    };
  };

  const lines = {
    cam: build("cam", lease.camMethod, lease.camFixedMonthly, camCapAnnual(lease, year)),
    insurance: build("insurance", lease.insuranceMethod, lease.insuranceFixedMonthly, null),
    taxes: build("taxes", lease.taxMethod, lease.taxFixedMonthly, null),
    repairs: build("repairs", lease.repairMethod, lease.repairFixedMonthly, has(lease.repairCapAnnual) ? n(lease.repairCapAnnual) : null),
  };
  const recoveriesMonthly = CHARGE_KEYS.reduce((s, k) => s + lines[k].monthly, 0);
  const base = n(lease.baseRent);
  return {
    share,
    base,
    lines,
    recoveriesMonthly: cents(recoveriesMonthly),
    grossMonthly: cents(base + recoveriesMonthly),
    capLossMonthly: cents(CHARGE_KEYS.reduce((s, k) => s + (lines[k].uncappedMonthly - lines[k].monthly), 0)),
  };
}
