/**
 * CAM / operating expense reconciliation (pure, integer cents, exact rationals; see money.ts).
 *
 * For one property and year:
 *  1. Recoverable pool per GL category = recoverable expenses in that category. NON_RECOVERABLE and
 *     non-recoverable-flagged expenses never enter it; ADMIN_FEE expenses don't either (the admin fee is
 *     computed per lease in step 5).
 *  2. Gross-up (per lease): VARIABLE categories are grossed up to the lease's gross-up occupancy when the
 *     property's average occupancy for the year (occupied sq ft-days / GLA-days) is below it:
 *       grossed = actual x target / occupancy.
 *  3. Tenant share per category = amount x pro rata share x occupancy factor (days the lease ran in the year /
 *     days in the year), rounded to the cent once per category. Excluded categories (per lease) and pools the lease
 *     doesn't reconcile are skipped: only PRO_RATA charges are reconciled; FIXED ones are flat by agreement and
 *     NOT_CHARGED ones are the landlord's.
 *  4. Caps: the lease's existing annual repairs cap limits the repairs pool (prorated by the occupancy factor).
 *     Then the recovery-terms cap limits CONTROLLABLE expenses (controllable CAM categories + repairs):
 *       CUMULATIVE      limit = base amount x (1 + pct)^(year - base year)
 *       NON_CUMULATIVE  limit = prior year's controllable charge x (1 + pct)
 *       FIXED_AMOUNT    limit = dollar amount
 *     each prorated by the occupancy factor. Uncontrollable items are never capped.
 *  5. Admin fee = admin fee % x (CAM + repairs after caps), plus taxes and insurance when the lease says so.
 *  6. Base year / expense stop: the tenant pays only the amount above
 *       BASE_YEAR     share x base-year recoverable expenses (x occupancy factor)
 *       EXPENSE_STOP  stop $/sq ft x tenant sq ft (x occupancy factor)
 *     never below zero.
 *  7. Balance = amount owed - estimates billed for the reconciled pools. Positive = tenant owes; negative = credit.
 */
import type { ChargeKey, Method } from "@/lib/charges";
import { CATEGORY, GL_CATEGORIES, type GlCategory } from "./categories";
import {
  ONE,
  add,
  ZERO,
  clamp01,
  cmp,
  div,
  minR,
  mul,
  mulCents,
  parseRatio,
  pctRatio,
  ratio,
  roundCents,
  toNumber,
  type Cents,
  type Ratio,
} from "./money";

export const POOLS: ChargeKey[] = ["cam", "repairs", "taxes", "insurance"];
export const POOL_LABELS: Record<ChargeKey, string> = { cam: "CAM", repairs: "Repairs & maintenance", taxes: "Real estate taxes", insurance: "Insurance" };

type Num = { toString(): string } | number | string | null | undefined;
const present = (v: Num): v is { toString(): string } | number | string => v != null && String(v).trim() !== "";

// ------------------------------------------------------------------ property pools
export interface ExpenseIn {
  category: GlCategory;
  recoverable: boolean;
  amountCents: Cents;
}

export interface CategoryPool {
  category: GlCategory;
  label: string;
  pool: ChargeKey;
  controllable: boolean;
  variable: boolean;
  actualCents: Cents;
}

/** Step 1: recoverable actuals per category (only categories with a pool; ADMIN_FEE excluded). */
export function recoverablePools(expenses: ExpenseIn[]): CategoryPool[] {
  const by = new Map<GlCategory, Cents>();
  for (const e of expenses) {
    const info = CATEGORY[e.category];
    if (!e.recoverable || !info.pool || e.category === "ADMIN_FEE") continue;
    by.set(e.category, (by.get(e.category) ?? 0) + e.amountCents);
  }
  return GL_CATEGORIES.filter((c) => by.has(c)).map((c) => ({
    category: c,
    label: CATEGORY[c].label,
    pool: CATEGORY[c].pool!,
    controllable: CATEGORY[c].controllable,
    variable: CATEGORY[c].variable,
    actualCents: by.get(c)!,
  }));
}

/** Step 2: the amount a lease with `target` gross-up sees for one category. */
export function grossUp(actual: Cents, variable: boolean, occupancy: Ratio, target: Ratio | null): Cents {
  if (!variable || !target || occupancy.num <= 0n) return actual;
  if (cmp(occupancy, target) >= 0) return actual;
  return mulCents(actual, div(target, occupancy));
}

// ------------------------------------------------------------------ lease terms
export type StopType = "NONE" | "BASE_YEAR" | "EXPENSE_STOP";
export type ReconCapType = "NONE" | "CUMULATIVE" | "NON_CUMULATIVE" | "FIXED_AMOUNT";

export interface RecoveryTermsIn {
  grossUpPct?: Num;
  adminFeePct?: Num;
  adminFeeOnTaxesInsurance?: boolean;
  stopType?: StopType;
  baseYear?: number | null;
  baseYearAmountCents?: Cents | null;
  expenseStopPsfCents?: Cents | null;
  capType?: ReconCapType;
  capPct?: Num;
  capBaseYear?: number | null;
  capBaseAmountCents?: Cents | null;
  priorYearControllableCents?: Cents | null;
  excludedCategories?: GlCategory[];
}

export interface ReconLeaseIn {
  leaseId: string;
  tenantName: string;
  unitSqFt: Num;
  proRataOverridePct: Num;
  methods: Record<ChargeKey, Method>;
  repairCapAnnual?: Num; // USD per year (existing lease field)
  /** Days the lease ran in the year / days in the year. */
  occupancyFactor: Ratio;
  terms: RecoveryTermsIn | null;
  /** Estimates billed for the year, by pool. */
  estimatesCents: Record<ChargeKey, Cents>;
}

/** Exact pro rata share: manual override % or unit sq ft / GLA, clamped to 0..100%. */
export function exactShare(unitSqFt: Num, overridePct: Num, gla: Num): { ratio: Ratio; source: "override" | "sqft" | "none" } {
  if (present(overridePct)) return { ratio: clamp01(pctRatio(overridePct)), source: "override" };
  if (present(unitSqFt) && present(gla)) {
    const s = parseRatio(unitSqFt);
    const g = parseRatio(gla);
    if (s.num > 0n && g.num > 0n) return { ratio: minR(ONE, div(s, g)), source: "sqft" };
  }
  return { ratio: ZERO, source: "none" };
}

/** (1 + pct)^years exactly. */
const growth = (pct: Ratio, years: number): Ratio => {
  let r = ONE;
  const f = ratio(pct.num + pct.den, pct.den);
  for (let i = 0; i < years; i++) r = mul(r, f);
  return r;
};

export interface CapResult {
  type: ReconCapType;
  limitCents: Cents | null;
  controllableCents: Cents;
  reductionCents: Cents;
  note: string;
}

export function controllableCap(terms: RecoveryTermsIn | null, year: number, controllable: Cents, occ: Ratio): CapResult {
  const type = terms?.capType ?? "NONE";
  const none = { type, limitCents: null, controllableCents: controllable, reductionCents: 0 };
  if (!terms || type === "NONE") return { ...none, type: "NONE", note: "No cap" };
  let annual: Ratio | null = null;
  let note = "";
  if (type === "FIXED_AMOUNT" && terms.capBaseAmountCents != null) {
    annual = ratio(terms.capBaseAmountCents);
    note = "Annual dollar cap on controllable expenses";
  } else if (type === "CUMULATIVE" && terms.capBaseAmountCents != null && present(terms.capPct) && terms.capBaseYear != null) {
    const years = Math.max(0, year - terms.capBaseYear);
    annual = mul(ratio(terms.capBaseAmountCents), growth(pctRatio(terms.capPct), years));
    note = `Cumulative ${String(terms.capPct)}%/yr from ${terms.capBaseYear} (${years} yr compounded)`;
  } else if (type === "NON_CUMULATIVE" && terms.priorYearControllableCents != null && present(terms.capPct)) {
    annual = mul(ratio(terms.priorYearControllableCents), growth(pctRatio(terms.capPct), 1));
    note = `Non-cumulative ${String(terms.capPct)}% over last year's controllable charge`;
  }
  if (!annual) return { ...none, note: "Cap terms incomplete; not applied" };
  const limit = roundCents(mul(annual, occ));
  return { type, limitCents: limit, controllableCents: controllable, reductionCents: Math.max(0, controllable - limit), note };
}

// ------------------------------------------------------------------ per-lease result
export interface CategoryLine {
  category: GlCategory;
  label: string;
  pool: ChargeKey;
  controllable: boolean;
  actualCents: Cents;
  /** After this lease's gross-up. */
  grossedCents: Cents;
  tenantCents: Cents;
  status: "included" | "excluded" | "not_reconciled";
}

export interface LeaseRecon {
  leaseId: string;
  tenantName: string;
  share: { pct: number; source: "override" | "sqft" | "none" };
  occupancyFactor: number;
  grossUpApplied: boolean;
  lines: CategoryLine[];
  /** Tenant share before caps, by pool. */
  poolCents: Record<ChargeKey, Cents>;
  reconciledPools: ChargeKey[];
  fixedPools: ChargeKey[];
  repairCap: { limitCents: Cents; reductionCents: Cents } | null;
  cap: CapResult;
  adminFee: { pct: number; baseCents: Cents; cents: Cents };
  stop: { type: StopType; deductionCents: Cents; note: string };
  /** Pools after caps + admin fee, before the stop. */
  subtotalCents: Cents;
  /** What the tenant owes for the year. */
  recoverableCents: Cents;
  estimatesCents: Cents;
  estimatesByPool: Record<ChargeKey, Cents>;
  /** recoverable - estimates: positive = due from tenant, negative = credit. */
  balanceCents: Cents;
}

const zeroPools = (): Record<ChargeKey, Cents> => ({ cam: 0, repairs: 0, taxes: 0, insurance: 0 });

export function reconcileLease(input: ReconLeaseIn, prop: { year: number; gla: Num; occupancy: Ratio; pools: CategoryPool[] }): LeaseRecon {
  const t = input.terms;
  const share = exactShare(input.unitSqFt, input.proRataOverridePct, prop.gla);
  const occ = clamp01(input.occupancyFactor);
  const factor = mul(share.ratio, occ);
  const target = t && present(t.grossUpPct) ? pctRatio(t.grossUpPct) : null;
  const excluded = new Set(t?.excludedCategories ?? []);
  const reconciledPools = POOLS.filter((p) => input.methods[p] === "PRO_RATA");
  const fixedPools = POOLS.filter((p) => input.methods[p] === "FIXED");

  let grossUpApplied = false;
  const lines: CategoryLine[] = prop.pools.map((c) => {
    const grossed = grossUp(c.actualCents, c.variable, prop.occupancy, target);
    if (grossed !== c.actualCents) grossUpApplied = true;
    const status: CategoryLine["status"] = !reconciledPools.includes(c.pool) ? "not_reconciled" : excluded.has(c.category) ? "excluded" : "included";
    return {
      category: c.category,
      label: c.label,
      pool: c.pool,
      controllable: c.controllable,
      actualCents: c.actualCents,
      grossedCents: grossed,
      tenantCents: status === "included" ? mulCents(grossed, factor) : 0,
      status,
    };
  });

  const poolCents = zeroPools();
  for (const l of lines) poolCents[l.pool] += l.tenantCents;

  // 4a. existing lease repairs cap
  let repairCap: LeaseRecon["repairCap"] = null;
  let repairsAfter = poolCents.repairs;
  if (reconciledPools.includes("repairs") && present(input.repairCapAnnual)) {
    const limit = roundCents(mul(mul(parseRatio(input.repairCapAnnual), ratio(100)), occ));
    const reduction = Math.max(0, poolCents.repairs - limit);
    repairCap = { limitCents: limit, reductionCents: reduction };
    repairsAfter -= reduction;
  }
  // 4b. controllable cap
  const controllableCam = lines.filter((l) => l.pool === "cam" && l.controllable).reduce((s, l) => s + l.tenantCents, 0);
  const cap = controllableCap(t, prop.year, controllableCam + repairsAfter, occ);

  // 5. admin fee
  const adminPct = t && present(t.adminFeePct) ? pctRatio(t.adminFeePct) : ZERO;
  const adminBase = poolCents.cam + repairsAfter - cap.reductionCents + (t?.adminFeeOnTaxesInsurance ? poolCents.taxes + poolCents.insurance : 0);
  const adminFee = mulCents(adminBase, adminPct);

  const subtotal = poolCents.cam + repairsAfter - cap.reductionCents + poolCents.taxes + poolCents.insurance + adminFee;

  // 6. stop
  let deduction = 0;
  let stopNote = "None";
  const stopType = t?.stopType ?? "NONE";
  if (stopType === "BASE_YEAR" && t?.baseYearAmountCents != null) {
    deduction = mulCents(t.baseYearAmountCents, factor);
    stopNote = `Share of ${t.baseYear ?? "base"}-year expenses`;
  } else if (stopType === "EXPENSE_STOP" && t?.expenseStopPsfCents != null && present(input.unitSqFt)) {
    deduction = mulCents(t.expenseStopPsfCents, mul(parseRatio(input.unitSqFt), occ));
    stopNote = `Expense stop ${(t.expenseStopPsfCents / 100).toFixed(2)}/sq ft`;
  }
  deduction = Math.min(Math.max(0, deduction), subtotal);
  const recoverable = subtotal - deduction;

  const estimatesByPool = zeroPools();
  for (const p of reconciledPools) estimatesByPool[p] = input.estimatesCents[p] ?? 0;
  const estimates = reconciledPools.reduce((s, p) => s + estimatesByPool[p], 0);

  return {
    leaseId: input.leaseId,
    tenantName: input.tenantName,
    share: { pct: toNumber(share.ratio) * 100, source: share.source },
    occupancyFactor: toNumber(occ),
    grossUpApplied,
    lines,
    poolCents,
    reconciledPools,
    fixedPools,
    repairCap,
    cap,
    adminFee: { pct: toNumber(adminPct) * 100, baseCents: adminBase, cents: adminFee },
    stop: { type: stopType, deductionCents: deduction, note: stopNote },
    subtotalCents: subtotal,
    recoverableCents: recoverable,
    estimatesCents: estimates,
    estimatesByPool,
    balanceCents: recoverable - estimates,
  };
}

export interface PropertyRecon {
  year: number;
  occupancyPct: number;
  pools: CategoryPool[];
  totalRecoverableCents: Cents;
  leases: LeaseRecon[];
  totals: { recoverableCents: Cents; estimatesCents: Cents; balanceCents: Cents };
  /** Recoverable expenses the landlord absorbs (vacancy, caps, exclusions, non-reconciled pools); can be negative with gross-up / admin fees. */
  landlordAbsorbedCents: Cents;
}

export function reconcileProperty(input: {
  year: number;
  gla: Num;
  occupancy: Ratio;
  expenses: ExpenseIn[];
  leases: ReconLeaseIn[];
}): PropertyRecon {
  const pools = recoverablePools(input.expenses);
  const prop = { year: input.year, gla: input.gla, occupancy: clamp01(input.occupancy), pools };
  const leases = input.leases.map((l) => reconcileLease(l, prop));
  const total = pools.reduce((s, p) => s + p.actualCents, 0);
  const totals = {
    recoverableCents: leases.reduce((s, l) => s + l.recoverableCents, 0),
    estimatesCents: leases.reduce((s, l) => s + l.estimatesCents, 0),
    balanceCents: leases.reduce((s, l) => s + l.balanceCents, 0),
  };
  return {
    year: input.year,
    occupancyPct: toNumber(prop.occupancy) * 100,
    pools,
    totalRecoverableCents: total,
    leases,
    totals,
    landlordAbsorbedCents: total - totals.recoverableCents,
  };
}

/** Occupancy for gross-up: occupied sq ft-days / (GLA x days in year), as an exact ratio. */
export function averageOccupancy(units: { sqFt: Num; occupiedDays: number }[], gla: Num, daysInYear: number): Ratio {
  if (!present(gla)) return ZERO;
  const g = parseRatio(gla);
  if (g.num <= 0n) return ZERO;
  let occ = ZERO;
  for (const u of units) {
    if (!present(u.sqFt) || u.occupiedDays <= 0) continue;
    const sf = parseRatio(u.sqFt);
    occ = add(occ, mul(sf, ratio(u.occupiedDays)));
  }
  return clamp01(div(occ, mul(g, ratio(daysInYear))));
}
