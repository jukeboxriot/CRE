"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { vendorSchema } from "@/lib/validation";
import type { FormState } from "@/components/form";

function parse(fd: FormData) {
  const values: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$ACTION")) values[k] = v;
  const r = vendorSchema.safeParse(values);
  if (r.success) return { data: r.data };
  return {
    state: { error: "Please fix the highlighted fields.", fieldErrors: r.error.flatten().fieldErrors as Record<string, string[]>, values } as FormState,
  };
}

const refresh = () => revalidatePath("/", "layout");

async function owned(id: string) {
  const org = await getOrganization();
  return prisma.vendor.findFirst({ where: { id, organizationId: org.id }, select: { id: true } });
}

export async function createVendor(_prev: FormState, fd: FormData): Promise<FormState> {
  const p = parse(fd);
  if ("state" in p) return p.state;
  const org = await getOrganization();
  const { trades, ...rest } = p.data;
  await prisma.vendor.create({ data: { ...rest, specialties: trades, organizationId: org.id } });
  refresh();
  redirect("/vendors");
}

export async function updateVendor(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  if (!(await owned(id))) return { error: "Vendor not found." };
  const p = parse(fd);
  if ("state" in p) return p.state;
  const { trades, ...rest } = p.data;
  await prisma.vendor.update({
    where: { id },
    data: {
      name: rest.name,
      specialties: trades,
      contactName: rest.contactName ?? null,
      email: rest.email ?? null,
      phone: rest.phone ?? null,
      smsOptIn: rest.smsOptIn,
      coiExpiry: rest.coiExpiry ?? null,
    },
  });
  refresh();
  redirect("/vendors");
}

export async function deleteVendor(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await owned(id))) return { error: "Vendor not found." };
  const [workOrders, bids] = await Promise.all([
    prisma.workOrder.count({ where: { vendorId: id } }),
    prisma.bid.count({ where: { vendorId: id } }),
  ]);
  if (workOrders || bids) {
    return { error: `Can't delete: this vendor is on ${workOrders} work order(s) and has ${bids} bid(s).` };
  }
  await prisma.vendor.delete({ where: { id } });
  refresh();
  redirect("/vendors");
}
