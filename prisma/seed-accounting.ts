/**
 * Accounting demo data for the 4 seeded properties (integer cents throughout):
 *  - 2025 and 2026 operating budgets by GL category (2026 recoverable pools equal the property's existing budget
 *    fields, so lease estimates are unchanged; 2025 is ~3.5% lower)
 *  - expenses for all of 2025 and Jan-Nov 2026 (budget +/- deterministic variance), one linked to a completed work order
 *  - monthly rent + estimate charges Jan 2025 - Dec 2026 and payments, with a few delinquent tenants
 *  - security deposits and per-lease recovery terms
 *  - a 2025 CAM reconciliation in DRAFT for every property
 * Skips everything when the organization already has budgets.
 */
import type { PrismaClient } from "@prisma/client";
import { allocate, mulCents, ratio, toCents } from "../lib/accounting/money";
import { CATEGORY, type GlCategory } from "../lib/accounting/categories";
import { postMonthlyCharges } from "../lib/accounting/service";

// Deterministic PRNG so the demo numbers are stable run to run.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const EVEN = Array(12).fill(1);
const SEASON: Partial<Record<GlCategory, number[]>> = {
  LANDSCAPING: [5, 5, 8, 10, 11, 11, 11, 11, 10, 8, 5, 5],
  SNOW_REMOVAL: [40, 30, 5, 0, 0, 0, 0, 0, 0, 0, 5, 20],
  COMMON_UTILITIES: [7, 7, 7, 8, 9, 10, 11, 11, 9, 8, 7, 6],
  PARKING_LOT: [6, 6, 12, 6, 6, 12, 6, 6, 12, 6, 6, 16],
};

// Share of the property's CAM budget per CAM category.
const CAM_SPLIT: [GlCategory, number][] = [
  ["LANDSCAPING", 18],
  ["SNOW_REMOVAL", 2],
  ["PARKING_LOT", 14],
  ["COMMON_UTILITIES", 22],
  ["SECURITY", 10],
  ["JANITORIAL", 12],
  ["MANAGEMENT_FEE", 14],
  ["ADMIN_FEE", 8],
];

const DESCR: Partial<Record<GlCategory, string>> = {
  LANDSCAPING: "Grounds maintenance & irrigation",
  SNOW_REMOVAL: "Ice melt & freeze response",
  PARKING_LOT: "Sweeping, striping & lot lighting",
  COMMON_UTILITIES: "Common-area electric & water",
  SECURITY: "Patrol service & cameras",
  JANITORIAL: "Porter service & trash hauling",
  MANAGEMENT_FEE: "Property management fee",
  ADMIN_FEE: "Landlord administrative fee",
  REPAIRS_MAINTENANCE: "Common-area repairs & maintenance",
  INSURANCE: "Property & liability insurance",
  REAL_ESTATE_TAXES: "Real estate taxes (monthly accrual)",
  NON_RECOVERABLE: "Owner legal, leasing & entity costs",
};
const VENDOR_FOR: Partial<Record<GlCategory, string>> = {
  LANDSCAPING: "GreenEdge Landscape",
  PARKING_LOT: "Brightline Electric",
  REPAIRS_MAINTENANCE: "Capital City Mechanical",
};

type Line = { category: GlCategory; description: string; recoverable: boolean; monthlyCents: number[] };

function budget2026(p: { budgetCam: unknown; budgetInsurance: unknown; budgetTaxes: unknown; budgetRepairs: unknown; state: string }): Line[] {
  const c = (v: unknown) => toCents(String(v ?? 0));
  const split = CAM_SPLIT.filter(([cat]) => cat !== "SNOW_REMOVAL" || p.state === "TX");
  const camParts = allocate(c(p.budgetCam), split.map(([, w]) => w * 1000));
  const line = (category: GlCategory, annual: number, recoverable = true): Line => ({
    category,
    description: DESCR[category]!,
    recoverable,
    monthlyCents: allocate(annual, (SEASON[category] ?? EVEN).map((w) => w * 1000)),
  });
  const total = c(p.budgetCam) + c(p.budgetInsurance) + c(p.budgetTaxes) + c(p.budgetRepairs);
  return [
    ...split.map(([cat], i) => line(cat, camParts[i])),
    line("REPAIRS_MAINTENANCE", c(p.budgetRepairs)),
    line("INSURANCE", c(p.budgetInsurance)),
    line("REAL_ESTATE_TAXES", c(p.budgetTaxes)),
    line("NON_RECOVERABLE", Math.round((total * 0.03) / 1200) * 1200, false),
  ];
}

const PRIOR = ratio(1000, 1035); // 2025 = 2026 / 1.035

export async function seedAccounting(prisma: PrismaClient, organizationId: string) {
  if (await prisma.budget.count({ where: { organizationId } })) {
    console.log("Skipping accounting (budgets already exist)");
    return;
  }
  const rand = rng(20251231);
  const properties = await prisma.property.findMany({ where: { organizationId }, include: { units: { include: { leases: true } } }, orderBy: { name: "asc" } });
  const vendors = new Map((await prisma.vendor.findMany({ where: { organizationId }, select: { id: true, name: true } })).map((v) => [v.name, v.id]));

  // ---------------------------------------------------------------- budgets + expenses
  // Actual spend vs budget per property for 2025 (drives the reconciliation results).
  const drift2025: Record<string, number> = { "Lakeline Plaza": 1.06, "Riverwalk Dining Pavilion": 1.03, "Mesa Crossing": 0.97, "Harbor Street Corner": 1.05 };
  for (const p of properties) {
    const lines26 = budget2026(p);
    const lines25 = lines26.map((l) => ({ ...l, monthlyCents: l.monthlyCents.map((x) => Math.round(mulCents(x, PRIOR) / 100) * 100) }));
    for (const [year, lines] of [[2025, lines25], [2026, lines26]] as const) {
      await prisma.budget.create({
        data: {
          organizationId,
          propertyId: p.id,
          year,
          notes: year === 2026 ? "Approved operating budget. Recoverable pools drive monthly tenant estimates." : "Prior-year budget.",
          lines: { create: lines.map((l, i) => ({ ...l, order: i })) },
        },
      });
      const months = year === 2025 ? 12 : 11; // 2026: Jan-Nov closed
      const drift = year === 2025 ? drift2025[p.name] ?? 1 : 1.01;
      const rows = [];
      for (const l of lines) {
        if (l.category === "ADMIN_FEE") continue; // computed in the reconciliation, not invoiced
        for (let m = 0; m < months; m++) {
          const b = l.monthlyCents[m];
          if (!b) continue;
          const fixed = l.category === "REAL_ESTATE_TAXES" || l.category === "INSURANCE" || l.category === "MANAGEMENT_FEE";
          const f = fixed ? (l.category === "REAL_ESTATE_TAXES" && year === 2025 ? 1.02 : 1) : drift * (0.88 + rand() * 0.24);
          const amount = Math.round(b * f);
          rows.push({
            organizationId,
            propertyId: p.id,
            date: new Date(Date.UTC(year, m, fixed ? 28 : 5 + Math.floor(rand() * 20))),
            category: l.category,
            description: `${DESCR[l.category]} — ${new Date(Date.UTC(year, m, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })}`,
            amountCents: amount,
            recoverable: l.recoverable,
            vendorId: VENDOR_FOR[l.category] ? vendors.get(VENDOR_FOR[l.category]!) ?? null : null,
            invoiceNumber: fixed ? null : `INV-${year}${String(m + 1).padStart(2, "0")}-${Math.floor(rand() * 9000 + 1000)}`,
          });
        }
      }
      await prisma.expense.createMany({ data: rows });
    }
  }

  // Completed work order cost posted as an actual.
  const wo = await prisma.workOrder.findFirst({ where: { organizationId, status: "COMPLETED" }, include: { events: { where: { toStatus: "COMPLETED" } } } });
  if (wo) {
    await prisma.expense.create({
      data: {
        organizationId,
        propertyId: wo.propertyId,
        date: wo.events[0]?.createdAt ? new Date(Date.UTC(wo.events[0].createdAt.getUTCFullYear(), wo.events[0].createdAt.getUTCMonth(), wo.events[0].createdAt.getUTCDate())) : new Date(),
        category: "REPAIRS_MAINTENANCE",
        description: `Work order: ${wo.title}`,
        amountCents: 86_250,
        recoverable: true,
        vendorId: wo.vendorId,
        workOrderId: wo.id,
        invoiceNumber: "BL-20431",
      },
    });
  }

  // ---------------------------------------------------------------- leases: deposits + recovery terms
  const leases = properties.flatMap((p) => p.units.flatMap((u) => u.leases.map((l) => ({ l, u, p }))));
  const byTenant = new Map(leases.map((x) => [x.l.tenantName, x]));
  for (const { l, u } of leases) {
    const months = u.unitType === "restaurant" ? 3 : 2;
    await prisma.lease.update({ where: { id: l.id }, data: { securityDeposit: Math.round(Number(l.baseRent) * months) } });
  }

  // Controllable CAM a tenant would see on a budget (used to set realistic cap bases).
  const controllableShare = (tenant: string, scale: number) => {
    const x = byTenant.get(tenant);
    if (!x) return 0;
    const ctrl = (Number(x.p.budgetCam) * (18 + 14 + 10 + 12 + 14) / 100 + Number(x.p.budgetRepairs)) / 1.035;
    const gla = x.p.glaOverride ? Number(x.p.glaOverride) : x.p.units.reduce((s, u) => s + Number(u.sqFt ?? 0), 0);
    const share = x.l.proRataOverridePct != null ? Number(x.l.proRataOverridePct) / 100 : Number(x.u.sqFt) / gla;
    return Math.round(ctrl * share * scale) * 100;
  };

  const terms: Record<string, Parameters<typeof prisma.leaseRecoveryTerms.create>[0]["data"] extends infer D ? Omit<D & object, "lease" | "leaseId"> : never> = {
    "Bluebonnet Market": { grossUpPct: 95, adminFeePct: 0, excludedCategories: ["SECURITY"], notes: "Anchor: no admin fee; security excluded (anchor provides its own)." },
    "Nine Lives Pilates": { grossUpPct: 95, adminFeePct: 10, capType: "FIXED_AMOUNT", capBaseAmountCents: 1_800_000, notes: "Controllable CAM capped at $18,000/yr." },
    "Brasa Taqueria": { adminFeePct: 10, notes: "Fixed CAM per lease; taxes, insurance and repairs reconcile." },
    "Tidewater Coffee Roasters": { grossUpPct: 95, adminFeePct: 10 },
    "Wild Sage Boutique": { grossUpPct: 95, adminFeePct: 10 },
    "Pawsitive Grooming": { grossUpPct: 95, adminFeePct: 10 },
    "Casa del Rio Grill": { adminFeePct: 15, capType: "CUMULATIVE", capPct: 4, capBaseYear: 2024, capBaseAmountCents: controllableShare("Casa del Rio Grill", 0.9), notes: "Cumulative 4% cap on controllable CAM over 2024." },
    "Ember & Oak Steakhouse": { adminFeePct: 15 },
    "Mariposa Bakery": { adminFeePct: 15 },
    "La Cantina Vieja": { adminFeePct: 15, capType: "NON_CUMULATIVE", capPct: 5, priorYearControllableCents: controllableShare("La Cantina Vieja", 0.93), notes: "Non-cumulative 5% cap on controllable CAM." },
    "Desert Hardware Co.": { grossUpPct: 95, adminFeePct: 0, excludedCategories: ["JANITORIAL", "SECURITY"], notes: "Big box: 50% fixed share, no admin fee, janitorial and security excluded." },
    "Sunrise Furniture Outlet": { grossUpPct: 95, adminFeePct: 10, capType: "CUMULATIVE", capPct: 4, capBaseYear: 2024, capBaseAmountCents: controllableShare("Sunrise Furniture Outlet", 0.95) },
    "Copper State Dental": { grossUpPct: 95, adminFeePct: 10 },
    "Lotus Nail Bar": { grossUpPct: 95, adminFeePct: 10 },
    "Palmetto Oyster House": { adminFeePct: 12 },
    "Lowcountry Goods": { stopType: "BASE_YEAR", baseYear: 2023, baseYearAmountCents: 920_000, notes: "Modified gross: reimburses its share of insurance over the 2023 base year." },
    "Harborlight Studio": { adminFeePct: 10 },
  };
  for (const [tenant, data] of Object.entries(terms)) {
    const x = byTenant.get(tenant);
    if (x) await prisma.leaseRecoveryTerms.create({ data: { ...data, leaseId: x.l.id } });
  }

  // ---------------------------------------------------------------- charges + payments
  let posted = 0;
  for (let y = 2025; y <= 2026; y++) for (let m = 0; m < 12; m++) posted += await postMonthlyCharges(prisma, organizationId, new Date(Date.UTC(y, m, 1)));

  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  // Delinquency: share of each month's bill paid (default 1 = paid in full, on time).
  const PAY: Record<string, (y: number, m: number) => number> = {
    "Brasa Taqueria": (y, m) => (y === 2026 && m === 7 ? 0.6 : y === 2026 && m === 8 ? 0.5 : y === 2026 && m >= 9 ? 0 : 1),
    "Ember & Oak Steakhouse": (y, m) => (y === 2026 && m >= 10 ? 0 : 1),
    "Wild Sage Boutique": (y, m) => (y === 2026 && m === 9 ? 0.4 : 1),
    "Lotus Nail Bar": (y, m) => (y === 2026 && m === 11 ? 0 : 1),
  };
  const charges = await prisma.tenantCharge.findMany({ where: { organizationId }, orderBy: { dueDate: "asc" } });
  const byLeaseMonth = new Map<string, { leaseId: string; propertyId: string; due: Date; total: number }>();
  for (const c of charges) {
    const k = `${c.leaseId}|${c.dueDate.toISOString().slice(0, 7)}`;
    const e = byLeaseMonth.get(k) ?? { leaseId: c.leaseId, propertyId: c.propertyId, due: c.dueDate, total: 0 };
    e.total += c.amountCents;
    byLeaseMonth.set(k, e);
  }
  const tenantOf = new Map(leases.map((x) => [x.l.id, x.l.tenantName]));
  const payments = [];
  for (const e of byLeaseMonth.values()) {
    const tenant = tenantOf.get(e.leaseId)!;
    const share = PAY[tenant]?.(e.due.getUTCFullYear(), e.due.getUTCMonth()) ?? 1;
    const late = tenant === "Lowcountry Goods" ? 12 + Math.floor(rand() * 8) : Math.floor(rand() * 5);
    const date = new Date(e.due.getTime() + late * 86_400_000);
    if (share <= 0 || date.getTime() > todayUtc) continue;
    payments.push({
      organizationId,
      propertyId: e.propertyId,
      leaseId: e.leaseId,
      date,
      amountCents: Math.round(e.total * share),
      method: rand() < 0.7 ? "ach" : "check",
      reference: `PMT-${date.toISOString().slice(0, 10).replace(/-/g, "")}-${Math.floor(rand() * 900 + 100)}`,
    });
  }
  await prisma.payment.createMany({ data: payments });
  const brasa = byTenant.get("Brasa Taqueria");
  if (brasa)
    for (const m of [8, 9])
      await prisma.tenantCharge.create({ data: { organizationId, propertyId: brasa.p.id, leaseId: brasa.l.id, type: "LATE_FEE", dueDate: new Date(Date.UTC(2026, m, 10)), amountCents: 15_000, description: "Late fee (5% of past-due base rent, max $150)" } });

  // ---------------------------------------------------------------- 2025 CAM reconciliations (draft)
  for (const p of properties) await prisma.camReconciliation.create({ data: { organizationId, propertyId: p.id, year: 2025, notes: "Draft for review before statements go out." } });

  console.log(`Seeded accounting: ${properties.length * 2} budgets, charges ${posted}, payments ${payments.length}, ${Object.keys(terms).length} recovery terms, ${properties.length} draft 2025 reconciliations`);
}
