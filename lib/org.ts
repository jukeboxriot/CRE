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
