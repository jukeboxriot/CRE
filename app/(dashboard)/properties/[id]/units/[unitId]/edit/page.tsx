import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import UnitForm from "@/components/properties/UnitForm";
import { PageHeader } from "@/components/ui";
import { updateUnit } from "../../../../actions";

export default async function EditUnitPage({ params }: { params: Promise<{ id: string; unitId: string }> }) {
  const { id, unitId } = await params;
  const org = await getOrganization();
  const unit = await prisma.unit.findFirst({
    where: { id: unitId, propertyId: id, property: { organizationId: org.id } },
    include: { property: { select: { name: true } } },
  });
  if (!unit) notFound();
  return (
    <div>
      <PageHeader title={`Edit unit ${unit.unitNumber}`} sub={unit.property.name} />
      <UnitForm
        action={updateUnit.bind(null, id, unitId)}
        cancelHref={`/properties/${id}`}
        submitLabel="Save changes"
        defaults={{ unitNumber: unit.unitNumber, name: unit.name, sqFt: unit.sqFt != null ? Number(unit.sqFt) : null, unitType: unit.unitType }}
      />
    </div>
  );
}
