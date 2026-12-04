import type { MessageStatus, PrismaClient } from "@prisma/client";

/**
 * SMS demo data: vendor SMS opt-ins, tenant contacts and a handful of conversations, including one texted-in
 * request that became a work order and one unmatched text waiting for triage.
 * Every phone number is a fictional 555-01xx number. Idempotent: contacts are matched by phone, and the
 * conversations are only created when the organization has none.
 */
const OUR_NUMBER = "+15555550100";
const VENDOR_OPT_IN = ["Capital City Mechanical", "Hill Country Plumbing & Drain", "Brightline Electric", "Flame Guard Hood & Duct"];

const CONTACTS: { tenant: string; name: string; role: string; phone: string; email?: string; smsOptIn: boolean }[] = [
  { tenant: "Casa del Rio Grill", name: "Maria Alvarez", role: "General manager", phone: "+12105550131", email: "maria@casadelrio.example", smsOptIn: true },
  { tenant: "Ember & Oak Steakhouse", name: "James Whitfield", role: "Kitchen manager", phone: "+12105550132", smsOptIn: true },
  { tenant: "Bluebonnet Market", name: "Erin Cho", role: "Store manager", phone: "+15125550151", email: "erin.cho@bluebonnet.example", smsOptIn: true },
  { tenant: "Brasa Taqueria", name: "Luis Herrera", role: "Owner", phone: "+15125550152", smsOptIn: true },
  { tenant: "Tidewater Coffee Roasters", name: "Ava Brooks", role: "Shift lead", phone: "+15125550153", smsOptIn: true },
  { tenant: "Copper State Dental", name: "Nina Patel", role: "Office manager", phone: "+14805550133", smsOptIn: true },
  { tenant: "Lotus Nail Bar", name: "Kim Tran", role: "Owner", phone: "+14805550135", smsOptIn: false },
  { tenant: "Palmetto Oyster House", name: "Sam Greer", role: "General manager", phone: "+18435550134", smsOptIn: true },
];

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
const ref = (id: string) => `WO-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

type Msg = { in?: boolean; body: string; ago: number; kind?: string; status?: MessageStatus; manual?: boolean };

export async function seedSms(prisma: PrismaClient, organizationId: string) {
  await prisma.vendor.updateMany({ where: { organizationId, name: { in: VENDOR_OPT_IN } }, data: { smsOptIn: true } });

  const contactId = new Map<string, string>();
  for (const c of CONTACTS) {
    const lease = await prisma.lease.findFirst({ where: { tenantName: c.tenant, property: { organizationId } }, orderBy: { startDate: "desc" } });
    if (!lease) continue;
    const existing = await prisma.tenantContact.findFirst({ where: { leaseId: lease.id, phone: c.phone } });
    const row = existing ?? (await prisma.tenantContact.create({ data: { leaseId: lease.id, name: c.name, role: c.role, phone: c.phone, email: c.email, smsOptIn: c.smsOptIn } }));
    contactId.set(c.name, row.id);
  }
  console.log(`Seeded ${contactId.size} tenant contacts`);

  if ((await prisma.conversation.count({ where: { organizationId } })) > 0) {
    console.log("Skipping SMS conversations (organization already has some)");
    return;
  }
  const user = await prisma.user.findFirst({ where: { organizationId }, orderBy: { createdAt: "asc" } });

  const thread = async (
    phone: string,
    links: { workOrderId?: string; propertyId?: string | null; unitId?: string | null; tenantContactId?: string; vendorId?: string },
    msgs: Msg[],
  ) => {
    const last = Math.min(...msgs.map((m) => m.ago));
    const conv = await prisma.conversation.create({ data: { organizationId, phone, ...links, lastMessageAt: minutesAgo(last), createdAt: minutesAgo(Math.max(...msgs.map((m) => m.ago))) } });
    for (const m of msgs) {
      await prisma.message.create({
        data: {
          organizationId,
          conversationId: conv.id,
          direction: m.in ? "INBOUND" : "OUTBOUND",
          status: m.status ?? (m.in ? "RECEIVED" : "DELIVERED"),
          body: m.body,
          fromNumber: m.in ? phone : OUR_NUMBER,
          toNumber: m.in ? OUR_NUMBER : phone,
          kind: m.kind ?? (m.in ? "inbound" : "reply"),
          provider: "mock",
          workOrderId: links.workOrderId ?? null,
          propertyId: links.propertyId ?? null,
          tenantContactId: links.tenantContactId ?? null,
          vendorId: links.vendorId ?? null,
          sentById: !m.in && m.manual ? user?.id ?? null : null,
          createdAt: minutesAgo(m.ago),
        },
      });
    }
    return conv;
  };
  const wo = (title: string) =>
    prisma.workOrder.findFirst({
      where: { organizationId, title },
      include: { property: true, unit: true, vendor: true },
    });

  // 1. Walk-in cooler (Riverwalk, Suite A): vendor assignment + replies, tenant status update + reply.
  const cooler = await wo("Walk-in cooler not holding temperature");
  if (cooler?.vendor?.phone) {
    await thread(cooler.vendor.phone, { workOrderId: cooler.id, propertyId: cooler.propertyId, unitId: cooler.unitId, vendorId: cooler.vendor.id }, [
      { body: `CRE Platform: You've been assigned ${ref(cooler.id)} "${cooler.title}" at ${cooler.property.name}, Suite A (${cooler.property.address}, ${cooler.property.city}). Priority: High. Reply to this text to message the property manager. Reply STOP to opt out.`, ago: 60 * 26, kind: "vendor_assigned" },
      { in: true, body: "Got it. Tech can be there tomorrow 7am before lunch prep. Need the back door open.", ago: 60 * 25 },
      { body: "Back door will be unlocked at 6:45. Maria (GM) will meet your tech. Thanks!", ago: 60 * 24 - 10, manual: true },
      { in: true, body: "Compressor contactor is pitted, replacing it now. Should be holding 36F within the hour.", ago: 95 },
    ]);
    const maria = contactId.get("Maria Alvarez");
    if (maria) {
      await thread("+12105550131", { workOrderId: cooler.id, propertyId: cooler.propertyId, unitId: cooler.unitId, tenantContactId: maria }, [
        { body: `CRE Platform: Your maintenance request ${ref(cooler.id)} "${cooler.title}" at ${cooler.property.name}, Suite A has been assigned to a vendor. Reply here with any questions. Reply STOP to opt out.`, ago: 60 * 26 - 5, kind: "tenant_status" },
        { in: true, body: "Thank you! Cooler read 44F this morning, we moved product to the reach-ins.", ago: 60 * 25 - 20 },
      ]);
    }
  }

  // 2. Floor drain (Riverwalk, Suite B): vendor update with a reply.
  const drain = await wo("Floor drain backing up in kitchen");
  if (drain?.vendor?.phone) {
    await thread(drain.vendor.phone, { workOrderId: drain.id, propertyId: drain.propertyId, unitId: drain.unitId, vendorId: drain.vendor.id }, [
      { body: `CRE Platform: You've been assigned ${ref(drain.id)} "${drain.title}" at ${drain.property.name}, Suite B (${drain.property.address}, ${drain.property.city}). Priority: High. Reply to this text to message the property manager. Reply STOP to opt out.`, ago: 60 * 50, kind: "vendor_assigned" },
      { body: `CRE Platform: Update on ${ref(drain.id)} "${drain.title}" at ${drain.property.name}, Suite B: status is now In progress.`, ago: 60 * 30, kind: "vendor_update" },
      { in: true, body: "Jetted the line, heavy grease buildup. Recommend a grease trap pump-out this week. Want a quote?", ago: 60 * 6 },
    ]);
  }

  // 3. A tenant texted in a request; it became a work order (Lakeline Plaza, Suite 120).
  const luis = contactId.get("Luis Herrera");
  const brasa = await prisma.lease.findFirst({ where: { tenantName: "Brasa Taqueria", property: { organizationId } }, include: { unit: true } });
  const textedTitle = "The walk-in freezer door gasket is torn and the door won't seal";
  if (luis && brasa && user && !(await prisma.workOrder.findFirst({ where: { organizationId, title: textedTitle } }))) {
    const body = "The walk-in freezer door gasket is torn and the door won't seal. Ice building up on the floor inside.";
    const req = await prisma.workOrder.create({
      data: {
        organizationId,
        propertyId: brasa.propertyId,
        unitId: brasa.unitId,
        title: textedTitle,
        description: body,
        status: "OPEN",
        priority: "MEDIUM",
        category: "Refrigeration",
        source: "sms",
        reportedByContactId: luis,
        createdById: user.id,
        createdAt: minutesAgo(180),
      },
    });
    await prisma.workOrderEvent.create({
      data: { workOrderId: req.id, type: "CREATED", toStatus: "OPEN", message: `Texted in by Luis Herrera (+15125550152). Status Open (${ref(req.id)})`, createdById: user.id, createdAt: minutesAgo(180) },
    });
    await thread("+15125550152", { workOrderId: req.id, propertyId: brasa.propertyId, unitId: brasa.unitId, tenantContactId: luis }, [
      { in: true, body, ago: 180, kind: "request" },
      { body: `CRE Platform: Thanks, Luis. We logged your request as ${ref(req.id)} "${textedTitle}" and will text updates here. Start a text with NEW to report a different issue. Reply STOP to opt out.`, ago: 180, kind: "request_ack" },
    ]);
  }

  // 4. A general property chat (no work order) with Bluebonnet Market.
  const erin = contactId.get("Erin Cho");
  const bluebonnet = await prisma.lease.findFirst({ where: { tenantName: "Bluebonnet Market", property: { organizationId } } });
  if (erin && bluebonnet) {
    await thread("+15125550151", { propertyId: bluebonnet.propertyId, unitId: bluebonnet.unitId, tenantContactId: erin }, [
      { body: "Hi Erin, heads up: the parking lot is being restriped Sunday 6–10am. The north drive aisle will be closed. Reply STOP to opt out.", ago: 60 * 48, manual: true },
      { in: true, body: "Thanks for the heads up, I'll let our delivery driver know to use the south entrance.", ago: 60 * 47 },
    ]);
  }

  // 5. An unknown number: lands in the unmatched inbox for triage.
  await thread("+15125550199", {}, [
    { in: true, body: "Hi, this is Jordan, the new manager at Wild Sage Boutique. The fitting room light is out and the breaker keeps tripping. Who do I contact?", ago: 40 },
  ]);
  console.log("Seeded SMS conversations");
}
