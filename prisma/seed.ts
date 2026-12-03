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

// ---------------------------------------------------------------- portfolio demo data
// Dates are relative to "today" so the dashboard always has expiring leases / critical dates.
// Money convention: baseRent / camEstimate / taxEstimate / insuranceEst are MONTHLY amounts for
// the whole premises; the helper below derives them from annual $/sq ft figures.
type Tenant = {
  tenant: string;
  type?: "NNN" | "MODIFIED_GROSS" | "GROSS" | "PERCENTAGE";
  psf: number; // annual base rent $/sq ft
  cam?: number; // annual $/sq ft
  tax?: number;
  ins?: number;
  start: number; // months from this month (negative = past)
  end: number | null; // months from this month; null = open-ended
  pct?: boolean;
  notes?: string;
  critical?: { month: number; label: string }[];
};
type SeedUnit = { unitNumber: string; name?: string; sqFt: number; unitType: "retail" | "restaurant" | "storage"; leases: Tenant[] };
type SeedProperty = {
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  propertyType: "retail" | "restaurant" | "mixed";
  totalSqFt: number;
  lat: number;
  lng: number;
  units: SeedUnit[];
};

const monthStart = (offset: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
};
const monthEnd = (offset: number) => new Date(monthStart(offset + 1).getTime() - 86_400_000);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const monthly = (psf: number | undefined, sqFt: number) => (psf == null ? null : Math.round((psf * sqFt) / 12));

const portfolio: SeedProperty[] = [
  {
    name: "Lakeline Plaza",
    address: "11200 Lakeline Blvd",
    city: "Austin",
    state: "TX",
    zip: "78717",
    propertyType: "retail",
    totalSqFt: 22400,
    lat: 30.4707,
    lng: -97.8032,
    units: [
      { unitNumber: "100", name: "Anchor", sqFt: 12000, unitType: "retail", leases: [
        { tenant: "Bluebonnet Market", psf: 18, cam: 4.5, tax: 3.2, ins: 0.9, start: -46, end: 74,
          notes: "Anchor grocer. Two 5-year renewal options at 95% of FMV.",
          critical: [{ month: 62, label: "First renewal option notice due" }, { month: 20, label: "Annual CAM reconciliation" }] },
      ] },
      { unitNumber: "110", sqFt: 3200, unitType: "retail", leases: [
        { tenant: "Nine Lives Pilates", psf: 28, cam: 4.5, tax: 3.2, ins: 0.9, start: -53, end: 7,
          critical: [{ month: 1, label: "Renewal option notice due" }, { month: 7, label: "Lease expiration" }] },
      ] },
      { unitNumber: "120", name: "Taqueria", sqFt: 1800, unitType: "restaurant", leases: [
        { tenant: "Brasa Taqueria", psf: 34, cam: 4.5, tax: 3.2, ins: 0.9, start: -16, end: 44, pct: true,
          notes: "Percentage rent over natural breakpoint.",
          critical: [{ month: 2, label: "Sales report due (percentage rent)" }, { month: 8, label: "Rent escalation 3%" }] },
      ] },
      { unitNumber: "130", name: "Cafe end-cap", sqFt: 2400, unitType: "restaurant", leases: [
        { tenant: "Tidewater Coffee Roasters", psf: 32, cam: 4.5, tax: 3.2, ins: 0.9, start: -32, end: 4,
          critical: [{ month: 1, label: "Renewal option notice due" }] },
      ] },
      { unitNumber: "140", sqFt: 1600, unitType: "retail", leases: [
        { tenant: "Wild Sage Boutique", psf: 30, cam: 4.5, tax: 3.2, ins: 0.9, start: -40, end: -2, notes: "Vacated; unit being marketed." },
      ] },
      { unitNumber: "150", sqFt: 1400, unitType: "retail", leases: [
        { tenant: "Pawsitive Grooming", psf: 31, cam: 4.5, tax: 3.2, ins: 0.9, start: 1, end: 61,
          notes: "Lease signed; tenant improvements underway.",
          critical: [{ month: 1, label: "Rent commencement" }, { month: 13, label: "Rent escalation 3%" }] },
      ] },
    ],
  },
  {
    name: "Riverwalk Dining Pavilion",
    address: "315 Riverwalk Way",
    city: "San Antonio",
    state: "TX",
    zip: "78205",
    propertyType: "restaurant",
    totalSqFt: 14800,
    lat: 29.4241,
    lng: -98.4936,
    units: [
      { unitNumber: "A", name: "Riverfront Grill", sqFt: 5200, unitType: "restaurant", leases: [
        { tenant: "Casa del Rio Grill", psf: 38, cam: 7.5, tax: 5.1, ins: 1.4, start: -26, end: 34, pct: true,
          critical: [{ month: 10, label: "Grease trap inspection (tenant obligation)" }, { month: 22, label: "Renewal option notice due" }] },
      ] },
      { unitNumber: "B", name: "Steakhouse", sqFt: 3800, unitType: "restaurant", leases: [
        { tenant: "Ember & Oak Steakhouse", psf: 42, cam: 7.5, tax: 5.1, ins: 1.4, start: -51, end: 9,
          notes: "Tenant has signaled intent to renew; draft amendment pending.",
          critical: [{ month: 3, label: "Renewal option notice due" }, { month: 5, label: "Hood & duct cleaning certificate due" }] },
      ] },
      { unitNumber: "C", name: "Bakery", sqFt: 2600, unitType: "restaurant", leases: [
        { tenant: "Mariposa Bakery", psf: 30, cam: 7.5, tax: 5.1, ins: 1.4, start: -14, end: 46,
          critical: [{ month: 10, label: "Rent escalation 3%" }] },
      ] },
      { unitNumber: "D", name: "Former Cantina", sqFt: 2200, unitType: "restaurant", leases: [
        { tenant: "La Cantina Vieja", psf: 36, cam: 7.5, tax: 5.1, ins: 1.4, start: -70, end: -1, notes: "Second-generation restaurant space; hood and grease trap in place." },
      ] },
    ],
  },
  {
    name: "Mesa Crossing",
    address: "1840 S Power Rd",
    city: "Mesa",
    state: "AZ",
    zip: "85206",
    propertyType: "retail",
    totalSqFt: 27500,
    lat: 33.3813,
    lng: -111.6842,
    units: [
      { unitNumber: "1", name: "Big box", sqFt: 14000, unitType: "retail", leases: [
        { tenant: "Desert Hardware Co.", psf: 14, cam: 2.8, tax: 2.4, ins: 0.6, start: -80, end: 40,
          critical: [{ month: 28, label: "Renewal option notice due" }] },
      ] },
      { unitNumber: "2", sqFt: 6000, unitType: "retail", leases: [
        { tenant: "Sunrise Furniture Outlet", psf: 16, cam: 2.8, tax: 2.4, ins: 0.6, start: -49, end: 11,
          critical: [{ month: 5, label: "Renewal option notice due" }, { month: 11, label: "Lease expiration" }] },
      ] },
      { unitNumber: "3", sqFt: 3000, unitType: "retail", leases: [
        { tenant: "Copper State Dental", psf: 26, cam: 2.8, tax: 2.4, ins: 0.6, start: -20, end: 40,
          critical: [{ month: 4, label: "Rent escalation 2.5%" }] },
      ] },
      { unitNumber: "4", sqFt: 2000, unitType: "retail", leases: [
        { tenant: "Lotus Nail Bar", psf: 24, cam: 2.8, tax: 2.4, ins: 0.6, start: -9, end: 51, pct: false },
      ] },
      { unitNumber: "5", sqFt: 1500, unitType: "retail", leases: [] },
    ],
  },
  {
    name: "Harbor Street Corner",
    address: "42 Harbor St",
    city: "Charleston",
    state: "SC",
    zip: "29401",
    propertyType: "mixed",
    totalSqFt: 5900,
    lat: 32.7765,
    lng: -79.9311,
    units: [
      { unitNumber: "101", name: "Oyster bar", sqFt: 2800, unitType: "restaurant", leases: [
        { tenant: "Palmetto Oyster House", psf: 44, cam: 6.0, tax: 4.4, ins: 1.8, start: -22, end: 38, pct: true,
          critical: [{ month: 2, label: "Sales report due (percentage rent)" }, { month: 14, label: "Rent escalation 3%" }] },
      ] },
      { unitNumber: "102", sqFt: 1900, unitType: "retail", leases: [
        { tenant: "Lowcountry Goods", type: "MODIFIED_GROSS", psf: 40, ins: 1.8, start: -40, end: 14,
          notes: "Modified gross: landlord absorbs CAM and tax; tenant reimburses insurance.",
          critical: [{ month: 8, label: "Renewal option notice due" }] },
      ] },
      { unitNumber: "201", name: "Second floor", sqFt: 1200, unitType: "retail", leases: [
        { tenant: "Harborlight Studio", psf: 28, cam: 6.0, tax: 4.4, ins: 1.8, start: -30, end: -3 },
      ] },
    ],
  },
];

async function seedPortfolio() {
  let org = await prisma.organization.findFirst({ orderBy: { createdAt: "asc" } });
  if (!org) {
    org = await prisma.organization.create({ data: { name: "Demo Portfolio" } });
    console.log(`Created organization "${org.name}"`);
  }

  for (const sp of portfolio) {
    const exists = await prisma.property.findFirst({ where: { organizationId: org.id, name: sp.name } });
    if (exists) {
      console.log(`Skipping ${sp.name} (already exists)`);
      continue;
    }
    const { units, lat, lng, ...propertyData } = sp;
    const property = await prisma.property.create({ data: { ...propertyData, organizationId: org.id } });
    // Property.location is Unsupported(geometry) in Prisma, so write it with PostGIS directly.
    await prisma.$executeRaw`
      UPDATE "Property"
      SET location = ST_SetSRID(ST_MakePoint(${lng}::double precision, ${lat}::double precision), 4326)
      WHERE id = ${property.id}`;

    for (const su of units) {
      const { leases, ...unitData } = su;
      const unit = await prisma.unit.create({ data: { ...unitData, propertyId: property.id } });
      for (const t of leases) {
        await prisma.lease.create({
          data: {
            unitId: unit.id,
            propertyId: property.id,
            tenantName: t.tenant,
            leaseType: t.type ?? "NNN",
            startDate: monthStart(t.start),
            endDate: t.end == null ? null : monthEnd(t.end),
            baseRent: monthly(t.psf, su.sqFt) ?? 0,
            camEstimate: monthly(t.cam, su.sqFt),
            taxEstimate: monthly(t.tax, su.sqFt),
            insuranceEst: monthly(t.ins, su.sqFt),
            percentageRent: t.pct ?? false,
            notes: t.notes,
            criticalDates: t.critical?.length
              ? t.critical.map((c) => ({ date: iso(monthStart(c.month)), label: c.label }))
              : undefined,
          },
        });
      }
    }
    console.log(`Seeded ${sp.name}: ${units.length} units`);
  }
}

async function main() {
  await seedPortfolio();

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
