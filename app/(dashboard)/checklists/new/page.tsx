import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { CHECKLIST_TYPE_LABEL } from "@/lib/checklists";
import { OPEN_STATUSES } from "@/lib/work-orders";
import StartForm from "@/components/checklists/StartForm";
import { Card, PageHeader, linkCls } from "@/components/ui";
import Link from "next/link";
import { startChecklist } from "../actions";

export default async function StartChecklistPage({ searchParams }: { searchParams: Promise<{ templateId?: string; propertyId?: string; unitId?: string; workOrderId?: string }> }) {
  const sp = await searchParams;
  const org = await getOrganization();
  const [templates, properties] = await Promise.all([
    prisma.checklistTemplate.findMany({ where: { organizationId: org.id, active: true }, orderBy: { name: "asc" }, include: { _count: { select: { items: true } } } }),
    prisma.property.findMany({
      where: { organizationId: org.id },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        units: { orderBy: { unitNumber: "asc" }, select: { id: true, unitNumber: true, name: true } },
        workOrders: { where: { status: { in: OPEN_STATUSES } }, orderBy: { createdAt: "desc" }, select: { id: true, title: true } },
      },
    }),
  ]);
  return (
    <div>
      <PageHeader title="Start a checklist" sub="Pick a template and where it's being run. Items are copied from the template." />
      {templates.length === 0 ? (
        <Card>
          <p className="text-sm text-gray-600">
            There are no active templates. <Link href="/checklists/templates/new" className={linkCls}>Create a template</Link> first.
          </p>
        </Card>
      ) : (
        <StartForm
          action={startChecklist}
          templates={templates.map((t) => ({ id: t.id, label: `${t.name} — ${CHECKLIST_TYPE_LABEL[t.type]} (${t._count.items} items)` }))}
          properties={properties.map((p) => ({
            id: p.id,
            name: p.name,
            units: p.units.map((u) => ({ id: u.id, label: `Suite ${u.unitNumber}${u.name ? ` · ${u.name}` : ""}` })),
            workOrders: p.workOrders.map((w) => ({ id: w.id, label: w.title })),
          }))}
          defaults={sp}
        />
      )}
    </div>
  );
}
