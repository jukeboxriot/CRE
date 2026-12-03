import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { propertyContext } from "@/lib/charges";
import LeaseForm from "@/components/properties/LeaseForm";
import { PageHeader } from "@/components/ui";
import { createLease } from "../../../../../actions";

export default async function NewLeasePage({ params }: { params: Promise<{ id: string; unitId: string }> }) {
  const { id, unitId } = await params;
  const org = await getOrganization();
  const unit = await prisma.unit.findFirst({
    where: { id: unitId, propertyId: id, property: { organizationId: org.id } },
    include: { property: { include: { units: { select: { sqFt: true } } } } },
  });
  if (!unit) notFound();
  const ctx = propertyContext(unit.property);
  return (
    <div>
      <PageHeader title="Add lease" sub={`${unit.property.name} · Suite ${unit.unitNumber}`} />
      <LeaseForm
        action={createLease.bind(null, id, unitId)}
        cancelHref={`/properties/${id}`}
        submitLabel="Create lease"
        shareInfo={{ unitSqFt: unit.sqFt != null ? Number(unit.sqFt) : null, gla: ctx.gla, budgetTotal: ctx.budgetTotal }}
      />
    </div>
  );
}
