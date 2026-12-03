"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { ZodTypeAny, z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { getStorage } from "@/lib/storage";
import { cleanupHvacUnitPhotos } from "@/lib/photos/ownership";
import { hvacUnitSchema } from "@/lib/validation";
import type { FormState } from "@/components/form";

function raw(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$ACTION")) out[k] = v;
  return out;
}
function parse<S extends ZodTypeAny>(schema: S, fd: FormData): { data: z.infer<S> } | { state: FormState } {
  const values = raw(fd);
  const r = schema.safeParse(values);
  if (r.success) return { data: r.data };
  return { state: { error: "Please fix the highlighted fields.", fieldErrors: r.error.flatten().fieldErrors as Record<string, string[]>, values } };
}
const refresh = () => revalidatePath("/", "layout");

async function ownedProperty(id: string) {
  const org = await getOrganization();
  return prisma.property.findFirst({ where: { id, organizationId: org.id }, select: { id: true, organizationId: true } });
}
async function ownedUnit(propertyId: string, id: string) {
  const org = await getOrganization();
  return prisma.hvacUnit.findFirst({ where: { id, propertyId, organizationId: org.id }, select: { id: true } });
}

/** Optional-field blanks must be written as null on update so clearing a field sticks. */
const toColumns = (d: z.infer<typeof hvacUnitSchema>) => ({
  unitId: d.unitId ?? null,
  tag: d.tag,
  equipmentClass: d.equipmentClass,
  subtype: d.subtype,
  manufacturer: d.manufacturer ?? null,
  model: d.model ?? null,
  serialNumber: d.serialNumber ?? null,
  tonnage: d.tonnage ?? null,
  cfm: d.cfm ?? null,
  heatType: d.heatType ?? null,
  refrigerant: d.refrigerant ?? null,
  installDate: d.installDate ?? null,
  warrantyExpiry: d.warrantyExpiry ?? null,
  location: d.location ?? null,
  status: d.status,
  lastServiceDate: d.lastServiceDate ?? null,
  notes: d.notes ?? null,
});

async function checkRefs(propertyId: string, d: z.infer<typeof hvacUnitSchema>, values: Record<string, string>, selfId?: string): Promise<FormState | null> {
  const fieldErrors: Record<string, string[]> = {};
  if (d.unitId && !(await prisma.unit.findFirst({ where: { id: d.unitId, propertyId }, select: { id: true } }))) fieldErrors.unitId = ["That suite isn't part of this property"];
  const dup = await prisma.hvacUnit.findFirst({ where: { propertyId, tag: d.tag, ...(selfId ? { id: { not: selfId } } : {}) }, select: { id: true } });
  if (dup) fieldErrors.tag = [`"${d.tag}" is already used at this property. Tags must be unique per property.`];
  return Object.keys(fieldErrors).length ? { error: "Please fix the highlighted fields.", fieldErrors, values } : null;
}

export async function createHvacUnit(propertyId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const prop = await ownedProperty(propertyId);
  if (!prop) return { error: "Property not found." };
  const p = parse(hvacUnitSchema, fd);
  if ("state" in p) return p.state;
  const refErr = await checkRefs(propertyId, p.data, raw(fd));
  if (refErr) return refErr;
  let id: string;
  try {
    ({ id } = await prisma.hvacUnit.create({ data: { ...toColumns(p.data), propertyId, organizationId: prop.organizationId }, select: { id: true } }));
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { error: "Please fix the highlighted fields.", fieldErrors: { tag: ["That tag is already used at this property."] }, values: raw(fd) };
    throw e;
  }
  refresh();
  redirect(`/properties/${propertyId}/hvac/${id}`);
}

export async function updateHvacUnit(propertyId: string, id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  if (!(await ownedUnit(propertyId, id))) return { error: "HVAC unit not found." };
  const p = parse(hvacUnitSchema, fd);
  if ("state" in p) return p.state;
  const refErr = await checkRefs(propertyId, p.data, raw(fd), id);
  if (refErr) return refErr;
  const cols = toColumns(p.data);
  await prisma.$transaction([
    prisma.hvacUnit.update({ where: { id }, data: cols }),
    // photos uploaded to the unit follow the suite it serves
    prisma.photo.updateMany({ where: { hvacUnitId: id }, data: { unitId: cols.unitId } }),
  ]);
  refresh();
  redirect(`/properties/${propertyId}/hvac/${id}`);
}

/**
 * Photos linked from a property / suite / checklist / work order stay where they are; only the links go.
 * Photos uploaded directly to this unit are deleted (files too) unless a work order or another unit still links them.
 * Work orders about this unit are kept (they just lose the equipment link).
 */
export async function deleteHvacUnit(propertyId: string, id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await ownedUnit(propertyId, id))) return { error: "HVAC unit not found." };
  await cleanupHvacUnitPhotos({ db: prisma, storage: getStorage() }, id);
  await prisma.hvacUnit.delete({ where: { id } }); // WorkOrder.hvacUnitId -> null (onDelete: SetNull)
  refresh();
  redirect(`/properties/${propertyId}/hvac`);
}
