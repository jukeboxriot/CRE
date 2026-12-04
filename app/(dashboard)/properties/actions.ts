"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import type { ZodTypeAny, z } from "zod";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { setPropertyLocation } from "@/lib/location";
import { parseCriticalDates } from "@/lib/critical-dates";
import { leaseSchema, propertySchema, unitSchema } from "@/lib/validation";
import type { FormState } from "@/components/form";

function raw(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$ACTION")) out[k] = v;
  return out;
}

function parse<S extends ZodTypeAny>(schema: S, fd: FormData): { data: z.infer<S> } | { state: FormState } {
  const values = raw(fd);
  const result = schema.safeParse(values);
  if (result.success) return { data: result.data };
  return {
    state: {
      error: "Please fix the highlighted fields.",
      fieldErrors: result.error.flatten().fieldErrors as Record<string, string[]>,
      values,
    },
  };
}

const refresh = () => revalidatePath("/", "layout");

// Org-scoped lookups: nothing is touched unless it belongs to the current organization.
async function ownedProperty(id: string) {
  const org = await getOrganization();
  return prisma.property.findFirst({ where: { id, organizationId: org.id }, select: { id: true } });
}
async function ownedUnit(propertyId: string, unitId: string) {
  const org = await getOrganization();
  return prisma.unit.findFirst({
    where: { id: unitId, propertyId, property: { organizationId: org.id } },
    select: { id: true },
  });
}

// ---------------------------------------------------------------- properties
export async function createProperty(_prev: FormState, fd: FormData): Promise<FormState> {
  const p = parse(propertySchema, fd);
  if ("state" in p) return p.state;
  const org = await getOrganization();
  const { lat, lng, ...data } = p.data;
  const created = await prisma.property.create({ data: { ...data, organizationId: org.id }, select: { id: true } });
  if (lat !== undefined && lng !== undefined) await setPropertyLocation(created.id, { lat, lng });
  refresh();
  redirect(`/properties/${created.id}`);
}

export async function updateProperty(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  if (!(await ownedProperty(id))) return { error: "Property not found." };
  const p = parse(propertySchema, fd);
  if ("state" in p) return p.state;
  const { lat, lng, ...data } = p.data;
  await prisma.property.update({
    where: { id },
    // Optional numbers must be written as null when blank, otherwise Prisma keeps the old value.
    data: {
      ...data,
      totalSqFt: data.totalSqFt ?? null,
      glaOverride: data.glaOverride ?? null,
      budgetCam: data.budgetCam ?? null,
      budgetInsurance: data.budgetInsurance ?? null,
      budgetTaxes: data.budgetTaxes ?? null,
      budgetRepairs: data.budgetRepairs ?? null,
    },
  });
  await setPropertyLocation(id, lat !== undefined && lng !== undefined ? { lat, lng } : null);
  refresh();
  redirect(`/properties/${id}`);
}

export async function deleteProperty(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await ownedProperty(id))) return { error: "Property not found." };
  const [assets, hvac, photos, workOrders, floorPlans, checklists, accounting] = await Promise.all([
    prisma.asset.count({ where: { propertyId: id } }),
    prisma.hvacUnit.count({ where: { propertyId: id } }),
    prisma.photo.count({ where: { propertyId: id } }),
    prisma.workOrder.count({ where: { propertyId: id } }),
    prisma.floorPlan.count({ where: { propertyId: id } }),
    prisma.checklist.count({ where: { propertyId: id } }),
    Promise.all([
      prisma.budget.count({ where: { propertyId: id } }),
      prisma.expense.count({ where: { propertyId: id } }),
      prisma.tenantCharge.count({ where: { propertyId: id } }),
      prisma.payment.count({ where: { propertyId: id } }),
      prisma.camReconciliation.count({ where: { propertyId: id } }),
    ]).then((xs) => xs.reduce((a, b) => a + b, 0)),
  ]);
  const blockers = [
    assets && `${assets} asset(s)`,
    hvac && `${hvac} HVAC unit(s)`,
    checklists && `${checklists} checklist(s)`,
    photos && `${photos} photo(s)`,
    workOrders && `${workOrders} work order(s)`,
    floorPlans && `${floorPlans} floor plan(s)`,
    accounting && `${accounting} accounting record(s) (budgets, expenses, charges, payments, reconciliations)`,
  ].filter(Boolean);
  if (blockers.length) {
    return { error: `Can't delete: this property still has ${blockers.join(", ")}. Remove those first.` };
  }
  await prisma.$transaction([
    prisma.lease.deleteMany({ where: { propertyId: id } }),
    prisma.unit.deleteMany({ where: { propertyId: id } }),
    prisma.property.delete({ where: { id } }),
  ]);
  refresh();
  redirect("/properties");
}

// --------------------------------------------------------------------- units
export async function createUnit(propertyId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  if (!(await ownedProperty(propertyId))) return { error: "Property not found." };
  const p = parse(unitSchema, fd);
  if ("state" in p) return p.state;
  await prisma.unit.create({ data: { ...p.data, propertyId } });
  refresh();
  redirect(`/properties/${propertyId}`);
}

export async function updateUnit(propertyId: string, unitId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  if (!(await ownedUnit(propertyId, unitId))) return { error: "Unit not found." };
  const p = parse(unitSchema, fd);
  if ("state" in p) return p.state;
  await prisma.unit.update({
    where: { id: unitId },
    data: { ...p.data, name: p.data.name ?? null, sqFt: p.data.sqFt ?? null, unitType: p.data.unitType ?? null },
  });
  refresh();
  redirect(`/properties/${propertyId}`);
}

export async function deleteUnit(propertyId: string, unitId: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await ownedUnit(propertyId, unitId))) return { error: "Unit not found." };
  const [hvac, photos, workOrders, floorPlans, checklists, ledger] = await Promise.all([
    prisma.hvacUnit.count({ where: { unitId } }),
    prisma.photo.count({ where: { unitId } }),
    prisma.workOrder.count({ where: { unitId } }),
    prisma.floorPlan.count({ where: { unitId } }),
    prisma.checklist.count({ where: { unitId } }),
    Promise.all([prisma.tenantCharge.count({ where: { lease: { unitId } } }), prisma.payment.count({ where: { lease: { unitId } } })]).then(([a, b]) => a + b),
  ]);
  const blockers = [
    hvac && `${hvac} HVAC unit(s) serving it`,
    ledger && `leases with ${ledger} charge/payment record(s)`,
    checklists && `${checklists} checklist(s)`,
    photos && `${photos} photo(s)`,
    workOrders && `${workOrders} work order(s)`,
    floorPlans && `${floorPlans} floor plan(s)`,
  ].filter(Boolean);
  if (blockers.length) return { error: `Can't delete: this unit still has ${blockers.join(", ")}.` };
  await prisma.$transaction([
    prisma.lease.deleteMany({ where: { unitId } }),
    prisma.unit.delete({ where: { id: unitId } }),
  ]);
  refresh();
  redirect(`/properties/${propertyId}`);
}

// -------------------------------------------------------------------- leases
function leaseData(d: z.infer<typeof leaseSchema>) {
  const cd = d.criticalDates ? parseCriticalDates(d.criticalDates) : { ok: true as const, value: [] };
  const capIncrease = d.camCapType === "ANNUAL_INCREASE";
  const capAmount = d.camCapType !== "NONE";
  return {
    tenantName: d.tenantName,
    leaseType: d.leaseType,
    startDate: d.startDate,
    endDate: d.endDate ?? null,
    baseRent: d.baseRent,
    proRataOverridePct: d.proRataOverridePct ?? null,
    camMethod: d.camMethod,
    camFixedMonthly: d.camMethod === "FIXED" ? d.camFixedMonthly ?? null : null,
    insuranceMethod: d.insuranceMethod,
    insuranceFixedMonthly: d.insuranceMethod === "FIXED" ? d.insuranceFixedMonthly ?? null : null,
    taxMethod: d.taxMethod,
    taxFixedMonthly: d.taxMethod === "FIXED" ? d.taxFixedMonthly ?? null : null,
    repairMethod: d.repairMethod,
    repairFixedMonthly: d.repairMethod === "FIXED" ? d.repairFixedMonthly ?? null : null,
    // Only keep the cap inputs that belong to the chosen cap type.
    camCapType: d.camCapType,
    camCapAmount: capAmount ? d.camCapAmount ?? null : null,
    camCapIncreasePct: capIncrease ? d.camCapIncreasePct ?? null : null,
    camCapBaseYear: capIncrease ? d.camCapBaseYear ?? null : null,
    repairCapAnnual: d.repairCapAnnual ?? null,
    percentageRent: d.percentageRent,
    securityDeposit: d.securityDeposit ?? null,
    criticalDates: cd.ok && cd.value.length ? cd.value : undefined,
    notes: d.notes ?? null,
  };
}

export async function createLease(propertyId: string, unitId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  if (!(await ownedUnit(propertyId, unitId))) return { error: "Unit not found." };
  const p = parse(leaseSchema, fd);
  if ("state" in p) return p.state;
  await prisma.lease.create({ data: { ...leaseData(p.data), unitId, propertyId } });
  refresh();
  redirect(`/properties/${propertyId}`);
}

export async function updateLease(
  propertyId: string,
  unitId: string,
  leaseId: string,
  _prev: FormState,
  fd: FormData,
): Promise<FormState> {
  if (!(await ownedUnit(propertyId, unitId))) return { error: "Unit not found." };
  const existing = await prisma.lease.findFirst({ where: { id: leaseId, unitId }, select: { id: true } });
  if (!existing) return { error: "Lease not found." };
  const p = parse(leaseSchema, fd);
  if ("state" in p) return p.state;
  const data = leaseData(p.data);
  await prisma.lease.update({
    where: { id: leaseId },
    // Json column: undefined would leave the old value in place, so clear it explicitly (DbNull).
    data: { ...data, criticalDates: data.criticalDates ?? Prisma.DbNull },
  });
  refresh();
  redirect(`/properties/${propertyId}`);
}

export async function deleteLease(
  propertyId: string,
  unitId: string,
  leaseId: string,
  _prev: FormState,
  _fd: FormData,
): Promise<FormState> {
  if (!(await ownedUnit(propertyId, unitId))) return { error: "Unit not found." };
  const [charges, payments] = await Promise.all([prisma.tenantCharge.count({ where: { leaseId } }), prisma.payment.count({ where: { leaseId } })]);
  if (charges || payments) return { error: `Can't delete: this lease has ${charges} charge(s) and ${payments} payment(s) in accounting. Keep it for the tenant ledger (set an end date instead).` };
  await prisma.lease.deleteMany({ where: { id: leaseId, unitId } });
  refresh();
  redirect(`/properties/${propertyId}`);
}
