// Adds the accounting demo data to an existing database (the full `npm run prisma:seed` includes it too).
import { PrismaClient } from "@prisma/client";
import { seedAccounting } from "../prisma/seed-accounting";

const prisma = new PrismaClient();
async function main() {
  const org = await prisma.organization.findFirst({ orderBy: { createdAt: "asc" } });
  if (!org) throw new Error("No organization; run npm run prisma:seed first.");
  await seedAccounting(prisma, org.id);
}
main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
