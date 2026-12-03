import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import UnitForm from "@/components/properties/UnitForm";
import { PageHeader } from "@/components/ui";
import { createUnit } from "../../../actions";

export default async function NewUnitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const org = await getOrganization();
  const property = await prisma.property.findFirst({ where: { id, organizationId: org.id }, select: { name: true } });
  if (!property) notFound();
  return (
    <div>
      <PageHeader title="Add unit" sub={property.name} />
      <UnitForm action={createUnit.bind(null, id)} cancelHref={`/properties/${id}`} submitLabel="Add unit" />
    </div>
  );
}
