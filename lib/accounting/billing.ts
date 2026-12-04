/**
 * Monthly tenant billing (pure). A lease is billed for a month when it is in force on the 1st of that month
 * (no partial-month proration). Amounts come from the existing lease charge engine (lib/charges.ts) using the
 * property's budget for that year when one exists (recoverable budget lines summed by pool), else the property's
 * budget fields. Due date = the 1st.
 */
import { computeLeaseCharges, propertyContext, type ChargeKey, type LeaseChargeInput } from "@/lib/charges";
import { inForce } from "./rent-roll";
import { toCents, type Cents } from "./money";

export type BilledType = "BASE_RENT" | "CAM" | "REPAIRS" | "TAXES" | "INSURANCE";
export const POOL_CHARGE_TYPE: Record<ChargeKey, BilledType> = { cam: "CAM", repairs: "REPAIRS", taxes: "TAXES", insurance: "INSURANCE" };
export const CHARGE_TYPE_POOL: Partial<Record<string, ChargeKey>> = { CAM: "cam", REPAIRS: "repairs", TAXES: "taxes", INSURANCE: "insurance" };

export interface BillingProperty {
  glaOverride: LeaseChargeInput["baseRent"];
  units: { sqFt: LeaseChargeInput["baseRent"] }[];
  /** Annual budgets in CENTS by pool. */
  poolsCents: Record<ChargeKey, Cents>;
}

export interface MonthlyCharge {
  type: BilledType;
  amountCents: Cents;
}

export function monthlyCharges(
  lease: LeaseChargeInput & { startDate: Date; endDate: Date | null },
  unitSqFt: LeaseChargeInput["baseRent"],
  property: BillingProperty,
  period: Date, // first of month, UTC
): MonthlyCharge[] {
  if (!inForce(lease, period)) return [];
  const ctx = propertyContext({
    glaOverride: property.glaOverride,
    budgetCam: property.poolsCents.cam / 100,
    budgetInsurance: property.poolsCents.insurance / 100,
    budgetTaxes: property.poolsCents.taxes / 100,
    budgetRepairs: property.poolsCents.repairs / 100,
    units: property.units,
  });
  const c = computeLeaseCharges(lease, unitSqFt, ctx, period);
  const out: MonthlyCharge[] = [{ type: "BASE_RENT", amountCents: toCents(lease.baseRent ?? 0) }];
  for (const k of ["cam", "repairs", "taxes", "insurance"] as ChargeKey[]) out.push({ type: POOL_CHARGE_TYPE[k], amountCents: toCents(String(c.lines[k].monthly)) });
  return out.filter((x) => x.amountCents !== 0);
}

/** Monthly estimates for display (rent roll): CAM column = CAM + repairs. */
export function monthlyEstimates(charges: MonthlyCharge[]) {
  const get = (t: BilledType) => charges.find((c) => c.type === t)?.amountCents ?? 0;
  return { base: get("BASE_RENT"), cam: get("CAM") + get("REPAIRS"), taxes: get("TAXES"), insurance: get("INSURANCE") };
}
