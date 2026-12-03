import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { numOrNull } from "@/lib/calc";
import { getPropertyLocation } from "@/lib/location";
import PropertyForm from "@/components/properties/PropertyForm";
import { PageHeader } from "@/components/ui";
import { updateProperty } from "../../actions";

export default async function EditPropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const org = await getOrganization();
  const property = await prisma.property.findFirst({ where: { id, organizationId: org.id }, include: { units: { select: { sqFt: true } } } });
  if (!property) notFound();
  const loc = await getPropertyLocation(id);

  return (
    <div>
      <PageHeader title={`Edit ${property.name}`} />
      <PropertyForm
        action={updateProperty.bind(null, id)}
        cancelHref={`/properties/${id}`}
        submitLabel="Save changes"
        derivedGla={property.units.reduce((sum, u) => sum + Number(u.sqFt ?? 0), 0)}
        defaults={{
          name: property.name,
          address: property.address,
          city: property.city,
          state: property.state,
          zip: property.zip,
          propertyType: property.propertyType,
          totalSqFt: numOrNull(property.totalSqFt),
          glaOverride: numOrNull(property.glaOverride),
          budgetCam: numOrNull(property.budgetCam),
          budgetInsurance: numOrNull(property.budgetInsurance),
          budgetTaxes: numOrNull(property.budgetTaxes),
          budgetRepairs: numOrNull(property.budgetRepairs),
          lat: loc?.lat ?? null,
          lng: loc?.lng ?? null,
        }}
      />
    </div>
  );
}
