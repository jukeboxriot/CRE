"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import type { ZodTypeAny, z } from "zod";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import type { FormState } from "@/components/form";
import { budgetPools, CATEGORY, GL_CATEGORIES, type GlCategory } from "@/lib/accounting/categories";
import { copyLines, spreadAnnual } from "@/lib/accounting/budget";
import { toCents } from "@/lib/accounting/money";
import { computeRecon, postMonthlyCharges } from "@/lib/accounting/service";
import {
  billReconSchema,
  budgetSaveSchema,
  copyBudgetSchema,
  expenseSchema,
  newBudgetSchema,
  newReconSchema,
  paymentSchema,
  postChargesSchema,
  recoveryTermsSchema,
  workOrderCostSchema,
} from "@/lib/accounting/schemas";

const ARRAY_FIELDS = new Set(["excludedCategories"]);
function raw(fd: FormData): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of fd.entries()) {
    if (typeof v !== "string" || k.startsWith("$ACTION")) continue;
    if (ARRAY_FIELDS.has(k)) out[k] = [...((out[k] as string[]) ?? []), v];
    else out[k] = v;
  }
  return out;
}
function parse<S extends ZodTypeAny>(schema: S, fd: FormData): { data: z.infer<S> } | { state: FormState } {
  const values = raw(fd);
  const result = schema.safeParse(values);
  if (result.success) return { data: result.data };
  const echo = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Array.isArray(v) ? v.join(",") : v]));
  return { state: { error: "Please fix the highlighted fields.", fieldErrors: result.error.flatten().fieldErrors as Record<string, string[]>, values: echo } };
}
const refresh = () => revalidatePath("/", "layout");

async function ownedProperty(id: string) {
  const org = await getOrganization();
  return prisma.property.findFirst({ where: { id, organizationId: org.id } });
}
async function ownedBudget(id: string) {
  const org = await getOrganization();
  return prisma.budget.findFirst({ where: { id, organizationId: org.id }, include: { lines: { orderBy: { order: "asc" } }, property: true } });
}
async function ownedRecon(id: string) {
  const org = await getOrganization();
  return prisma.camReconciliation.findFirst({ where: { id, organizationId: org.id } });
}

// ------------------------------------------------------------------ budgets
type LineData = { category: GlCategory; description: string | null; recoverable: boolean; monthlyCents: number[] };

/** Starting lines for a budget from the property's annual budget fields (CAM split evenly across CAM categories). */
function linesFromProperty(p: { budgetCam: unknown; budgetInsurance: unknown; budgetTaxes: unknown; budgetRepairs: unknown }): LineData[] {
  const c = (v: unknown) => toCents(v == null ? 0 : String(v));
  const line = (category: GlCategory, annual: number): LineData => ({ category, description: null, recoverable: CATEGORY[category].recoverable, monthlyCents: spreadAnnual(annual) });
  return [line("COMMON_UTILITIES", c(p.budgetCam)), line("REPAIRS_MAINTENANCE", c(p.budgetRepairs)), line("INSURANCE", c(p.budgetInsurance)), line("REAL_ESTATE_TAXES", c(p.budgetTaxes))];
}
const blankLines = (): LineData[] => GL_CATEGORIES.map((category) => ({ category, description: null, recoverable: CATEGORY[category].recoverable, monthlyCents: Array(12).fill(0) }));

export async function createBudget(_prev: FormState, fd: FormData): Promise<FormState> {
  const p = parse(newBudgetSchema, fd);
  if ("state" in p) return p.state;
  const property = await ownedProperty(p.data.propertyId);
  if (!property) return { error: "Property not found." };
  if (await prisma.budget.findUnique({ where: { propertyId_year: { propertyId: property.id, year: p.data.year } } }))
    return { error: `${property.name} already has a ${p.data.year} budget.` };
  let lines: LineData[];
  let note: string | undefined;
  if (p.data.copy === "prior") {
    const prior = await prisma.budget.findUnique({ where: { propertyId_year: { propertyId: property.id, year: p.data.year - 1 } }, include: { lines: { orderBy: { order: "asc" } } } });
    if (!prior) return { error: `There is no ${p.data.year - 1} budget for ${property.name} to copy. Choose another starting point.`, values: raw(fd) as Record<string, string> };
    lines = copyLines(prior.lines as LineData[], p.data.increasePct);
    note = `Copied from ${p.data.year - 1}${p.data.increasePct ? ` (+${p.data.increasePct}%)` : ""}.`;
  } else lines = p.data.copy === "property" ? linesFromProperty(property) : blankLines();
  const created = await prisma.budget.create({
    data: { organizationId: property.organizationId, propertyId: property.id, year: p.data.year, notes: note, lines: { create: lines.map((l, i) => ({ ...l, order: i })) } },
  });
  refresh();
  redirect(`/accounting/budgets/${created.id}/edit`);
}

export async function saveBudget(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const b = await ownedBudget(id);
  if (!b) return { error: "Budget not found." };
  const p = parse(budgetSaveSchema, fd);
  if ("state" in p) return { ...p.state, error: "Some budget amounts are invalid. Use dollar amounts like 1234.56." };
  const lines = p.data.lines.map((l, i) => ({ budgetId: id, order: i, category: l.category, description: l.description ?? null, recoverable: l.recoverable, monthlyCents: l.monthly.map((m) => toCents(m)) }));
  await prisma.$transaction([prisma.budgetLine.deleteMany({ where: { budgetId: id } }), prisma.budgetLine.createMany({ data: lines }), prisma.budget.update({ where: { id }, data: { notes: p.data.notes ?? null } })]);
  refresh();
  redirect(`/accounting/budgets/${id}`);
}

export async function copyBudgetToNextYear(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const b = await ownedBudget(id);
  if (!b) return { error: "Budget not found." };
  const p = parse(copyBudgetSchema, fd);
  if ("state" in p) return p.state;
  const year = b.year + 1;
  if (await prisma.budget.findUnique({ where: { propertyId_year: { propertyId: b.propertyId, year } } })) return { error: `A ${year} budget already exists for ${b.property.name}.` };
  const created = await prisma.budget.create({
    data: {
      organizationId: b.organizationId,
      propertyId: b.propertyId,
      year,
      notes: `Copied from ${b.year}${p.data.increasePct ? ` (+${p.data.increasePct}%)` : ""}.`,
      lines: { create: copyLines(b.lines as LineData[], p.data.increasePct).map((l, i) => ({ category: l.category, description: l.description, recoverable: l.recoverable, monthlyCents: l.monthlyCents, order: i })) },
    },
  });
  refresh();
  redirect(`/accounting/budgets/${created.id}`);
}

/** Write the budget's recoverable pools to the property's budget fields, which the lease pages bill estimates from. */
export async function applyBudgetToEstimates(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  const b = await ownedBudget(id);
  if (!b) return { error: "Budget not found." };
  const pools = budgetPools(b.lines as LineData[]);
  const usd = (c: number) => (c / 100).toFixed(2);
  await prisma.property.update({ where: { id: b.propertyId }, data: { budgetCam: usd(pools.cam), budgetRepairs: usd(pools.repairs), budgetTaxes: usd(pools.taxes), budgetInsurance: usd(pools.insurance) } });
  refresh();
  redirect(`/accounting/budgets/${id}?applied=1`);
}

export async function deleteBudget(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  const b = await ownedBudget(id);
  if (!b) return { error: "Budget not found." };
  await prisma.budget.delete({ where: { id } });
  refresh();
  redirect("/accounting/budgets");
}

// ------------------------------------------------------------------ expenses
export async function createExpense(_prev: FormState, fd: FormData): Promise<FormState> {
  const p = parse(expenseSchema, fd);
  if ("state" in p) return p.state;
  const property = await ownedProperty(p.data.propertyId);
  if (!property) return { error: "Property not found." };
  if (p.data.workOrderId && !(await prisma.workOrder.findFirst({ where: { id: p.data.workOrderId, propertyId: property.id } }))) return { error: "That work order isn't at this property." };
  await prisma.expense.create({
    data: {
      organizationId: property.organizationId,
      propertyId: property.id,
      date: p.data.date,
      category: p.data.category,
      description: p.data.description,
      amountCents: toCents(p.data.amount),
      recoverable: p.data.category === "NON_RECOVERABLE" ? false : p.data.recoverable,
      vendorId: p.data.vendorId ?? null,
      invoiceNumber: p.data.invoiceNumber ?? null,
      workOrderId: p.data.workOrderId ?? null,
    },
  });
  refresh();
  redirect(`/accounting/expenses?propertyId=${property.id}&added=1`);
}

export async function deleteExpense(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  const org = await getOrganization();
  const r = await prisma.expense.deleteMany({ where: { id, organizationId: org.id } });
  if (!r.count) return { error: "Expense not found." };
  refresh();
  return undefined;
}

/** Post a completed work order's cost as an actual expense (budget vs actual, operating statement, CAM pool). */
export async function postWorkOrderCost(workOrderId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const org = await getOrganization();
  const wo = await prisma.workOrder.findFirst({ where: { id: workOrderId, organizationId: org.id } });
  if (!wo) return { error: "Work order not found." };
  if (wo.status !== "COMPLETED") return { error: "Only completed work orders can post costs." };
  const p = parse(workOrderCostSchema, fd);
  if ("state" in p) return p.state;
  await prisma.expense.create({
    data: {
      organizationId: org.id,
      propertyId: wo.propertyId,
      date: p.data.date,
      category: p.data.category,
      description: `Work order: ${wo.title}`,
      amountCents: toCents(p.data.amount),
      recoverable: p.data.category === "NON_RECOVERABLE" ? false : p.data.recoverable,
      vendorId: wo.vendorId,
      workOrderId: wo.id,
      invoiceNumber: p.data.invoiceNumber ?? null,
    },
  });
  refresh();
  redirect(`/work-orders/${wo.id}`);
}

// ------------------------------------------------------------------ receivables
export async function recordPayment(_prev: FormState, fd: FormData): Promise<FormState> {
  const p = parse(paymentSchema, fd);
  if ("state" in p) return p.state;
  const org = await getOrganization();
  const lease = await prisma.lease.findFirst({ where: { id: p.data.leaseId, property: { organizationId: org.id } } });
  if (!lease) return { error: "Lease not found." };
  await prisma.payment.create({
    data: { organizationId: org.id, propertyId: lease.propertyId, leaseId: lease.id, date: p.data.date, amountCents: toCents(p.data.amount), method: p.data.method ?? null, reference: p.data.reference ?? null, notes: p.data.notes ?? null },
  });
  refresh();
  redirect(`/accounting/receivables?paid=${lease.id}`);
}

export async function deletePayment(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  const org = await getOrganization();
  const r = await prisma.payment.deleteMany({ where: { id, organizationId: org.id } });
  if (!r.count) return { error: "Payment not found." };
  refresh();
  return undefined;
}

export async function postCharges(_prev: FormState, fd: FormData): Promise<FormState> {
  const p = parse(postChargesSchema, fd);
  if ("state" in p) return p.state;
  const org = await getOrganization();
  if (p.data.propertyId && !(await ownedProperty(p.data.propertyId))) return { error: "Property not found." };
  const [y, m] = p.data.month.split("-").map(Number);
  const n = await postMonthlyCharges(prisma, org.id, new Date(Date.UTC(y, m - 1, 1)), p.data.propertyId);
  refresh();
  redirect(`/accounting/receivables?posted=${n}&month=${p.data.month}`);
}

// ------------------------------------------------------------------ CAM reconciliation
export async function createRecon(_prev: FormState, fd: FormData): Promise<FormState> {
  const p = parse(newReconSchema, fd);
  if ("state" in p) return p.state;
  const property = await ownedProperty(p.data.propertyId);
  if (!property) return { error: "Property not found." };
  const existing = await prisma.camReconciliation.findUnique({ where: { propertyId_year: { propertyId: property.id, year: p.data.year } } });
  if (existing) redirect(`/accounting/cam-reconciliation/${existing.id}`);
  const r = await prisma.camReconciliation.create({ data: { organizationId: property.organizationId, propertyId: property.id, year: p.data.year } });
  refresh();
  redirect(`/accounting/cam-reconciliation/${r.id}`);
}

async function billLines(tx: Prisma.TransactionClient, recon: { id: string; organizationId: string; propertyId: string; year: number }, dueDate: Date) {
  const lines = await tx.camReconciliationLine.findMany({ where: { reconciliationId: recon.id } });
  const rows = lines
    .filter((l) => l.balanceCents !== 0)
    .map((l) => ({
      organizationId: recon.organizationId,
      propertyId: recon.propertyId,
      leaseId: l.leaseId,
      type: "CAM_TRUE_UP" as const,
      dueDate,
      amountCents: l.balanceCents,
      description: `${recon.year} CAM reconciliation ${l.balanceCents > 0 ? "balance due" : "credit"}`,
      camReconciliationId: recon.id,
    }));
  if (rows.length) await tx.tenantCharge.createMany({ data: rows });
  await tx.camReconciliation.update({ where: { id: recon.id }, data: { status: "BILLED", billedAt: new Date() } });
  return rows.length;
}

export async function finalizeRecon(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const recon = await ownedRecon(id);
  if (!recon) return { error: "Reconciliation not found." };
  if (recon.status !== "DRAFT") return { error: "Only a draft can be finalized." };
  const ctx = await computeRecon(prisma, recon.organizationId, recon.propertyId, recon.year);
  if (!ctx) return { error: "Property not found." };
  if (ctx.recon.totalRecoverableCents === 0) return { error: `No recoverable ${recon.year} expenses are recorded for this property yet.` };
  const billNow = fd.get("billNow") === "on";
  const dueRaw = String(fd.get("dueDate") ?? "");
  const due = billNow ? billReconSchema.safeParse({ dueDate: dueRaw }) : null;
  if (due && !due.success) return { error: "Choose a due date for the true-up charges.", fieldErrors: { dueDate: ["Choose a due date"] } };
  const { recon: r, gla } = ctx;
  await prisma.$transaction(async (tx) => {
    await tx.camReconciliationLine.deleteMany({ where: { reconciliationId: id } });
    await tx.camReconciliationLine.createMany({
      data: r.leases.map((l) => ({ reconciliationId: id, leaseId: l.leaseId, recoverableCents: l.recoverableCents, estimatesCents: l.estimatesCents, balanceCents: l.balanceCents, detail: l as unknown as Prisma.InputJsonValue })),
    });
    await tx.camReconciliation.update({
      where: { id },
      data: { status: "FINALIZED", finalizedAt: new Date(), snapshot: { gla, occupancyPct: r.occupancyPct, pools: r.pools, totalRecoverableCents: r.totalRecoverableCents, totals: r.totals, landlordAbsorbedCents: r.landlordAbsorbedCents } as unknown as Prisma.InputJsonValue },
    });
    if (due?.success) await billLines(tx, recon, due.data.dueDate);
  });
  refresh();
  redirect(`/accounting/cam-reconciliation/${id}`);
}

export async function billRecon(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const recon = await ownedRecon(id);
  if (!recon) return { error: "Reconciliation not found." };
  if (recon.status !== "FINALIZED") return { error: "Finalize the reconciliation before billing it." };
  const p = billReconSchema.safeParse({ dueDate: fd.get("dueDate") });
  if (!p.success) return { error: "Choose a due date for the true-up charges.", fieldErrors: { dueDate: ["Choose a due date"] } };
  await prisma.$transaction((tx) => billLines(tx, recon, p.data.dueDate));
  refresh();
  redirect(`/accounting/cam-reconciliation/${id}`);
}

export async function reopenRecon(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  const recon = await ownedRecon(id);
  if (!recon) return { error: "Reconciliation not found." };
  if (recon.status !== "FINALIZED") return { error: recon.status === "BILLED" ? "Billed reconciliations can't be reopened; their true-ups are on tenant ledgers." : "Already a draft." };
  await prisma.$transaction([prisma.camReconciliationLine.deleteMany({ where: { reconciliationId: id } }), prisma.camReconciliation.update({ where: { id }, data: { status: "DRAFT", finalizedAt: null, snapshot: Prisma.DbNull } })]);
  refresh();
  redirect(`/accounting/cam-reconciliation/${id}`);
}

export async function deleteRecon(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  const recon = await ownedRecon(id);
  if (!recon) return { error: "Reconciliation not found." };
  if (recon.status !== "DRAFT") return { error: "Only drafts can be deleted." };
  await prisma.camReconciliation.delete({ where: { id } });
  refresh();
  redirect("/accounting/cam-reconciliation");
}

// ------------------------------------------------------------------ recovery terms (lease page)
export async function saveRecoveryTerms(propertyId: string, unitId: string, leaseId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const org = await getOrganization();
  const lease = await prisma.lease.findFirst({ where: { id: leaseId, unitId, propertyId, property: { organizationId: org.id } } });
  if (!lease) return { error: "Lease not found." };
  const p = parse(recoveryTermsSchema, fd);
  if ("state" in p) return p.state;
  const d = p.data;
  const c = (v?: string) => (v == null ? null : toCents(v));
  const data = {
    grossUpPct: d.grossUpPct ?? null,
    adminFeePct: d.adminFeePct ?? null,
    adminFeeOnTaxesInsurance: d.adminFeeOnTaxesInsurance,
    stopType: d.stopType,
    baseYear: d.stopType === "BASE_YEAR" ? d.baseYear ?? null : null,
    baseYearAmountCents: d.stopType === "BASE_YEAR" ? c(d.baseYearAmount) : null,
    expenseStopPsfCents: d.stopType === "EXPENSE_STOP" ? c(d.expenseStopPsf) : null,
    capType: d.capType,
    capPct: d.capType === "CUMULATIVE" || d.capType === "NON_CUMULATIVE" ? d.capPct ?? null : null,
    capBaseYear: d.capType === "CUMULATIVE" ? d.capBaseYear ?? null : null,
    capBaseAmountCents: d.capType === "CUMULATIVE" || d.capType === "FIXED_AMOUNT" ? c(d.capBaseAmount) : null,
    priorYearControllableCents: d.capType === "NON_CUMULATIVE" ? c(d.priorYearControllable) : null,
    excludedCategories: d.excludedCategories,
    notes: d.notes ?? null,
  };
  await prisma.leaseRecoveryTerms.upsert({ where: { leaseId }, create: { ...data, leaseId }, update: data });
  refresh();
  redirect(`/properties/${propertyId}/units/${unitId}/leases/${leaseId}?terms=saved`);
}
