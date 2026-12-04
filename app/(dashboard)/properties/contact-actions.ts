"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { tenantContactSchema } from "@/lib/validation";
import type { FormState } from "@/components/form";

const refresh = () => revalidatePath("/", "layout");

async function ownedLease(propertyId: string, unitId: string, leaseId: string) {
  const org = await getOrganization();
  return prisma.lease.findFirst({ where: { id: leaseId, unitId, propertyId, property: { organizationId: org.id } }, select: { id: true } });
}

export async function addTenantContact(propertyId: string, unitId: string, leaseId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  if (!(await ownedLease(propertyId, unitId, leaseId))) return { error: "Lease not found." };
  const values: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$ACTION")) values[k] = v;
  const r = tenantContactSchema.safeParse(values);
  if (!r.success) return { error: "Please fix the highlighted fields.", fieldErrors: r.error.flatten().fieldErrors as Record<string, string[]>, values };
  await prisma.tenantContact.create({
    data: { leaseId, name: r.data.name, role: r.data.role ?? null, phone: r.data.phone ?? null, email: r.data.email ?? null, smsOptIn: r.data.smsOptIn },
  });
  refresh();
  return undefined;
}

export async function setTenantContactOptIn(propertyId: string, unitId: string, leaseId: string, contactId: string, on: boolean, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await ownedLease(propertyId, unitId, leaseId))) return { error: "Lease not found." };
  const c = await prisma.tenantContact.findFirst({ where: { id: contactId, leaseId } });
  if (!c) return { error: "Contact not found." };
  if (on && !c.phone) return { error: "Add a mobile number first." };
  await prisma.tenantContact.update({ where: { id: c.id }, data: { smsOptIn: on } });
  refresh();
  return undefined;
}

export async function deleteTenantContact(propertyId: string, unitId: string, leaseId: string, contactId: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await ownedLease(propertyId, unitId, leaseId))) return { error: "Lease not found." };
  // Text threads stay (their contact link is cleared); the work orders the contact reported stay too.
  await prisma.tenantContact.deleteMany({ where: { id: contactId, leaseId } });
  refresh();
  return undefined;
}
