import type { PrismaClient, WorkOrderPriority as P, WorkOrderStatus as S } from "@prisma/client";

/**
 * Demo vendors + work orders. Idempotent: vendors are matched by name, and work orders are only
 * seeded when the organization has none. Pins are offset a few tens of metres from each property's
 * stored point (the seed property coordinates are approximate city points, not surveyed buildings).
 * Dates are relative to today so the overdue / upcoming mix always looks right.
 */

const vendors = [
  { name: "Capital City Mechanical", contactName: "Dana Ortiz", email: "dispatch@capitalcitymech.example", phone: "(512) 555-0142", specialties: ["HVAC", "Refrigeration"], rating: 4.6, coi: 200 },
  { name: "Hill Country Plumbing & Drain", contactName: "Marcus Bell", email: "service@hillcountryplumbing.example", phone: "(512) 555-0177", specialties: ["Plumbing", "Grease Trap"], rating: 4.4, coi: 120 },
  { name: "Brightline Electric", contactName: "Priya Nair", email: "jobs@brightlineelectric.example", phone: "(210) 555-0108", specialties: ["Electrical", "Lighting"], rating: 4.8, coi: 300 },
  { name: "Flame Guard Hood & Duct", contactName: "Tom Reyes", email: "office@flameguardhood.example", phone: "(210) 555-0163", specialties: ["Kitchen Exhaust / Hood", "Fire Suppression"], rating: 4.5, coi: 25 },
  { name: "Summit Roofing Co.", contactName: "Alicia Park", email: "estimates@summitroofing.example", phone: "(480) 555-0194", specialties: ["Roofing"], rating: 4.2, coi: -15 }, // COI expired
  { name: "GreenEdge Landscape", contactName: "Luis Moreno", email: "crew@greenedge.example", phone: "(843) 555-0121", specialties: ["Landscaping", "Irrigation"], rating: 4.0, coi: 180 },
];

type Bid = { vendor: string; amount?: number; status: "requested" | "submitted" | "accepted" | "rejected"; notes?: string; daysAgo: number };
type Wo = {
  property: string;
  unit?: string;
  title: string;
  description: string;
  category: string;
  priority: P;
  status: S;
  vendor?: string;
  nte?: number;
  due?: number; // days from today (negative = past)
  scheduled?: number;
  created: number; // days ago
  history?: { to: S; daysAgo: number }[]; // transitions after creation, oldest first
  dLat: number;
  dLng: number;
  where: string;
  bids?: Bid[];
  notes?: { text: string; daysAgo: number }[];
};

const workOrders: Wo[] = [
  // ---- Lakeline Plaza
  { property: "Lakeline Plaza", unit: "100", title: "Rooftop HVAC unit not cooling — anchor store", description: "RTU-2 over the sales floor is tripping on high head pressure. Store temperature is 84°F. Tenant reports merchandise at risk.", category: "HVAC", priority: "EMERGENCY", status: "IN_PROGRESS", vendor: "Capital City Mechanical", nte: 4800, due: -4, scheduled: -2, created: 9,
    history: [{ to: "PENDING_VENDOR", daysAgo: 8 }, { to: "IN_PROGRESS", daysAgo: 2 }], dLat: 0.00022, dLng: 0.00018, where: "Roof, northwest corner above RTU-2",
    notes: [{ text: "Tech on site: condenser coil fouled, compressor contactor pitted. Waiting on part, ETA 2 days.", daysAgo: 2 }] },
  { property: "Lakeline Plaza", title: "Parking lot light pole #7 out", description: "Pole on the east drive aisle has been dark for two weeks. Possible failed driver or photocell.", category: "Electrical", priority: "MEDIUM", status: "OPEN", vendor: "Brightline Electric", nte: 650, due: 6, created: 5, dLat: -0.00012, dLng: 0.00046, where: "East drive aisle, pole 7",
    bids: [{ vendor: "Brightline Electric", status: "requested", daysAgo: 4 }] },
  { property: "Lakeline Plaza", unit: "120", title: "Taqueria hood and grease duct cleaning", description: "Quarterly exhaust cleaning is due per fire marshal tag. Include rooftop fan service and photo report.", category: "Kitchen Exhaust / Hood", priority: "HIGH", status: "BID_REQUESTED", nte: 2000, due: 9, created: 6,
    history: [{ to: "BID_REQUESTED", daysAgo: 5 }], dLat: 0.00006, dLng: -0.00024, where: "Rear of Suite 120, roof fan",
    bids: [{ vendor: "Flame Guard Hood & Duct", amount: 1850, status: "submitted", notes: "Includes fan hinge kit and post-clean photos", daysAgo: 3 }] },
  { property: "Lakeline Plaza", title: "Irrigation zone 4 broken — dead turf at entrance", description: "Broken head and a leaking lateral at the monument sign.", category: "Landscaping", priority: "LOW", status: "OPEN", vendor: "GreenEdge Landscape", nte: 900, due: 21, created: 3, dLat: -0.00035, dLng: -0.00005, where: "Entrance monument sign planter" },

  // ---- Riverwalk Dining Pavilion
  { property: "Riverwalk Dining Pavilion", unit: "A", title: "Walk-in cooler not holding temperature", description: "Walk-in is reading 49°F. Evaporator fan intermittently stops. Tenant moved product to a rented reefer trailer.", category: "Refrigeration", priority: "EMERGENCY", status: "PENDING_VENDOR", vendor: "Capital City Mechanical", nte: 3150, due: -2, scheduled: 1, created: 7,
    history: [{ to: "BID_REQUESTED", daysAgo: 6 }, { to: "PENDING_VENDOR", daysAgo: 4 }], dLat: -0.00018, dLng: 0.00027, where: "Back-of-house, rear of Riverfront Grill",
    bids: [{ vendor: "Capital City Mechanical", amount: 3150, status: "accepted", notes: "Replace evaporator fan motor + defrost heater", daysAgo: 4 }],
    notes: [{ text: "Motor on order, vendor scheduled for tomorrow morning.", daysAgo: 1 }] },
  { property: "Riverwalk Dining Pavilion", unit: "B", title: "Floor drain backing up in kitchen", description: "Grease trap overflowing into the kitchen floor drain at close of service. Needs pump-out and line jetting.", category: "Plumbing", priority: "HIGH", status: "IN_PROGRESS", vendor: "Hill Country Plumbing & Drain", nte: 1800, due: 1, scheduled: 0, created: 3,
    history: [{ to: "PENDING_VENDOR", daysAgo: 2 }, { to: "IN_PROGRESS", daysAgo: 0 }], dLat: 0.00012, dLng: 0.00034, where: "Steakhouse kitchen, grease trap in rear service yard" },
  { property: "Riverwalk Dining Pavilion", unit: "A", title: "Ansul system semi-annual inspection and hood tag", description: "Fire suppression semi-annual inspection and hood filter replacement.", category: "Kitchen Exhaust / Hood", priority: "MEDIUM", status: "OPEN", vendor: "Flame Guard Hood & Duct", nte: 700, due: 14, created: 4, dLat: -0.00005, dLng: 0.00004, where: "Hood over main cook line" },
  { property: "Riverwalk Dining Pavilion", title: "Patio string lights and receptacle repair", description: "GFCI trip on patio receptacles; three strands dark.", category: "Electrical", priority: "LOW", status: "COMPLETED", vendor: "Brightline Electric", nte: 900, due: -8, scheduled: -6, created: 16,
    history: [{ to: "PENDING_VENDOR", daysAgo: 14 }, { to: "IN_PROGRESS", daysAgo: 6 }, { to: "COMPLETED", daysAgo: 5 }], dLat: 0.00031, dLng: -0.00022, where: "River-facing patio",
    notes: [{ text: "Replaced two GFCI receptacles and a water-damaged junction box. Invoice $780.", daysAgo: 5 }] },

  // ---- Mesa Crossing
  { property: "Mesa Crossing", title: "Pothole at main entrance drive aisle", description: "Large pothole at the Main St entrance turn lane; two tenant complaints and a customer tire claim.", category: "Paving / Parking Lot", priority: "MEDIUM", status: "OPEN", due: -10, created: 20, dLat: 0.00048, dLng: -0.00021, where: "Main entrance turn lane, 20 ft in from curb cut",
    notes: [{ text: "Collecting paving patch quotes. No paving vendor on file yet.", daysAgo: 12 }] },
  { property: "Mesa Crossing", unit: "3", title: "Roof leak over dental suite", description: "Stained ceiling tile and active drip in operatory 2 during the last storm.", category: "Roofing", priority: "HIGH", status: "BID_REQUESTED", nte: 7000, due: 5, created: 8,
    history: [{ to: "BID_REQUESTED", daysAgo: 6 }], dLat: -0.00024, dLng: 0.00031, where: "Roof above Suite 3, near parapet drain",
    bids: [
      { vendor: "Summit Roofing Co.", amount: 6400, status: "submitted", notes: "Patch and re-flash parapet, 5-year workmanship warranty", daysAgo: 3 },
      { vendor: "Capital City Mechanical", status: "rejected", notes: "Declined — outside scope", daysAgo: 5 },
    ] },
  { property: "Mesa Crossing", unit: "4", title: "Nail bar floor sink draining slowly", description: "Tenant reports slow drain in the pedicure room. Needs camera inspection.", category: "Plumbing", priority: "MEDIUM", status: "DRAFT", created: 1, dLat: 0.00009, dLng: -0.00042, where: "Suite 4, rear service corridor" },

  // ---- Harbor Street Corner
  { property: "Harbor Street Corner", title: "Sidewalk planters overgrown and dead", description: "Street-facing planters need replanting and seasonal cleanup before the city walkthrough.", category: "Landscaping", priority: "LOW", status: "OPEN", vendor: "GreenEdge Landscape", nte: 450, due: -6, created: 18, dLat: 0.00007, dLng: 0.00019, where: "Harbor St sidewalk, three planters" },
  { property: "Harbor Street Corner", unit: "101", title: "Exhaust fan belt squealing at oyster bar", description: "Upblast fan belt squeal reported by neighbours; fan vibration noticeable on the roof.", category: "Kitchen Exhaust / Hood", priority: "HIGH", status: "OPEN", vendor: "Flame Guard Hood & Duct", nte: 800, due: 3, created: 2, dLat: -0.00011, dLng: -0.00016, where: "Roof exhaust fan, rear of building",
    bids: [{ vendor: "Flame Guard Hood & Duct", status: "requested", daysAgo: 1 }] },
  { property: "Harbor Street Corner", title: "Blade sign flickering — electrical", description: "Replaced by tenant's sign vendor; no longer needed.", category: "Electrical", priority: "LOW", status: "CANCELLED", vendor: "Brightline Electric", nte: 500, due: -12, created: 25,
    history: [{ to: "CANCELLED", daysAgo: 20 }], dLat: 0.00016, dLng: 0.00005, where: "Blade sign above Suite 102 entry" },
  { property: "Harbor Street Corner", unit: "201", title: "Service second-floor HVAC before re-leasing", description: "Suite 201 is vacant. Replace filters, test heating and cooling, and check condensate drain.", category: "HVAC", priority: "MEDIUM", status: "PENDING_VENDOR", vendor: "Capital City Mechanical", nte: 600, due: 12, scheduled: 10, created: 6,
    history: [{ to: "PENDING_VENDOR", daysAgo: 4 }], dLat: -0.00004, dLng: 0.00033, where: "Mechanical closet, second floor landing" },
];

const day = 86_400_000;
const utcMidnight = (offset: number) => {
  const n = new Date();
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate() + offset));
};
const ago = (days: number) => new Date(Date.now() - days * day);
const label = (s: S) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

export async function seedWorkOrders(prisma: PrismaClient, organizationId: string) {
  const vendorIds = new Map<string, string>();
  for (const v of vendors) {
    const { coi, rating, ...rest } = v;
    const existing = await prisma.vendor.findFirst({ where: { organizationId, name: v.name } });
    const vendor =
      existing ??
      (await prisma.vendor.create({ data: { ...rest, rating, coiExpiry: utcMidnight(coi), organizationId } }));
    vendorIds.set(v.name, vendor.id);
    if (!existing) console.log(`Seeded vendor ${v.name}`);
  }

  if ((await prisma.workOrder.count({ where: { organizationId } })) > 0) {
    console.log("Skipping work orders (organization already has some)");
    return;
  }

  let user = await prisma.user.findFirst({ where: { organizationId }, orderBy: { createdAt: "asc" } });
  if (!user) {
    user = await prisma.user.upsert({
      where: { email: "manager@demo.local" },
      update: {},
      create: { organizationId, email: "manager@demo.local", name: "Portfolio Manager", role: "property_manager" },
    });
  }

  let made = 0;
  for (const w of workOrders) {
    const property = await prisma.property.findFirst({ where: { organizationId, name: w.property } });
    if (!property) {
      console.log(`  skip "${w.title}": property ${w.property} not found`);
      continue;
    }
    const unit = w.unit ? await prisma.unit.findFirst({ where: { propertyId: property.id, unitNumber: w.unit } }) : null;
    const accepted = w.bids?.find((b) => b.status === "accepted");
    const vendorId = w.vendor ? vendorIds.get(w.vendor) : accepted ? vendorIds.get(accepted.vendor) : undefined;

    const wo = await prisma.workOrder.create({
      data: {
        organizationId,
        propertyId: property.id,
        unitId: unit?.id,
        title: w.title,
        description: w.description,
        category: w.category,
        status: w.status,
        priority: w.priority,
        locationDescription: w.where,
        nteAmount: w.nte,
        dueDate: w.due == null ? undefined : utcMidnight(w.due),
        scheduledDate: w.scheduled == null ? undefined : utcMidnight(w.scheduled),
        createdById: user.id,
        vendorId,
        createdAt: ago(w.created),
      },
    });

    // WorkOrder.locationPin is Unsupported(geometry): write it with PostGIS, offset from the property point.
    await prisma.$executeRaw`
      UPDATE "WorkOrder"
      SET "locationPin" = ST_SetSRID(ST_MakePoint(
            ROUND((ST_X(p.location::geometry) + ${w.dLng}::double precision)::numeric, 6)::double precision,
            ROUND((ST_Y(p.location::geometry) + ${w.dLat}::double precision)::numeric, 6)::double precision), 4326)
      FROM "Property" p
      WHERE "WorkOrder".id = ${wo.id} AND p.id = ${property.id} AND p.location IS NOT NULL`;

    // Activity log, with explicit timestamps.
    const events: { type: "CREATED" | "STATUS_CHANGE" | "NOTE" | "BID_ADDED" | "BID_ACCEPTED" | "BID_REJECTED"; message: string; at: Date; from?: S; to?: S }[] = [];
    events.push({ type: "CREATED", message: "Work order created", at: ago(w.created), to: w.status === "DRAFT" ? "DRAFT" : "OPEN" });
    let prev: S = w.status === "DRAFT" ? "DRAFT" : "OPEN";
    for (const h of w.history ?? []) {
      events.push({ type: "STATUS_CHANGE", message: `Status changed from ${label(prev)} to ${label(h.to)}`, at: ago(h.daysAgo), from: prev, to: h.to });
      prev = h.to;
    }
    for (const n of w.notes ?? []) events.push({ type: "NOTE", message: n.text, at: ago(n.daysAgo) });

    for (const b of w.bids ?? []) {
      const bidVendor = vendorIds.get(b.vendor)!;
      const submitted = b.amount != null;
      await prisma.bid.create({
        data: {
          workOrderId: wo.id,
          vendorId: bidVendor,
          amount: b.amount,
          notes: b.notes,
          status: b.status,
          submittedAt: submitted ? ago(b.daysAgo) : undefined,
          createdAt: ago(b.daysAgo + (submitted ? 0.5 : 0)),
        },
      });
      events.push({
        type: "BID_ADDED",
        message: submitted ? `Bid from ${b.vendor}: ${usd(b.amount!)}` : `Bid requested from ${b.vendor}`,
        at: ago(b.daysAgo + (submitted ? 0.5 : 0)),
      });
      if (b.status === "accepted")
        events.push({ type: "BID_ACCEPTED", message: `Accepted ${b.vendor}'s bid of ${usd(b.amount!)}; vendor assigned, NTE set`, at: ago(b.daysAgo) });
      if (b.status === "rejected") events.push({ type: "BID_REJECTED", message: `Rejected ${b.vendor}'s bid`, at: ago(b.daysAgo - 0.2) });
    }

    events.sort((a, b) => a.at.getTime() - b.at.getTime());
    await prisma.workOrderEvent.createMany({
      data: events.map((e) => ({
        workOrderId: wo.id,
        type: e.type,
        message: e.message,
        fromStatus: e.from,
        toStatus: e.to,
        createdById: user!.id,
        createdAt: e.at,
      })),
    });
    made++;
  }
  console.log(`Seeded ${made} work orders`);
}
