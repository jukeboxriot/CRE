import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const restaurantSymbols = [
  { name: "Walk-in Cooler", category: "REFRIGERATION" as const, isRestaurantSpecific: true },
  { name: "Walk-in Freezer", category: "REFRIGERATION" as const, isRestaurantSpecific: true },
  { name: "Floor Drain", category: "PLUMBING" as const, isRestaurantSpecific: true },
  { name: "Exhaust Hood / Hood Vent", category: "HVAC" as const, isRestaurantSpecific: true },
  { name: "Dishwasher", category: "KITCHEN" as const, isRestaurantSpecific: true },
  { name: "3-Compartment Sink", category: "KITCHEN" as const, isRestaurantSpecific: true },
  { name: "Hand Sink", category: "PLUMBING" as const, isRestaurantSpecific: true },
  { name: "Grease Trap", category: "PLUMBING" as const, isRestaurantSpecific: true },
  { name: "Ice Machine", category: "KITCHEN" as const, isRestaurantSpecific: true },
  { name: "Ansul System", category: "FIRE_SAFETY" as const, isRestaurantSpecific: true },
  { name: "Electrical Panel", category: "ELECTRICAL" as const, isRestaurantSpecific: false },
  { name: "HVAC Rooftop Unit", category: "HVAC" as const, isRestaurantSpecific: false },
];

async function main() {
  console.log("Seeding SymbolLibrary...");

  // SymbolLibrary.name is not unique in the schema, so upsert({ where: { name } }) is invalid.
  for (const symbol of restaurantSymbols) {
    const existing = await prisma.symbolLibrary.findFirst({
      where: { name: symbol.name },
    });
    if (!existing) {
      await prisma.symbolLibrary.create({ data: symbol });
    }
  }

  console.log("Seeding complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
