import { cache } from "react";
import { prisma } from "@/lib/prisma";

/**
 * No auth yet: the app is scoped to the first Organization (oldest by createdAt).
 * Replace with the session's organization once auth lands.
 */
export const getOrganization = cache(async () => {
  const org = await prisma.organization.findFirst({ orderBy: { createdAt: "asc" } });
  if (!org) {
    throw new Error("No organization found. Run `npm run prisma:seed` to create one.");
  }
  return org;
});

/**
 * No auth yet: acts as the organization's first user (oldest). A placeholder "Portfolio Manager"
 * is created if the org has none, because WorkOrder.createdById is required.
 */
export const getCurrentUser = cache(async () => {
  const org = await getOrganization();
  const existing = await prisma.user.findFirst({ where: { organizationId: org.id }, orderBy: { createdAt: "asc" } });
  if (existing) return existing;
  return prisma.user.upsert({
    where: { email: "manager@demo.local" },
    update: {},
    create: { organizationId: org.id, email: "manager@demo.local", name: "Portfolio Manager", role: "property_manager" },
  });
});
