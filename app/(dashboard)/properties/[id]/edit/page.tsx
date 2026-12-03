import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { getPropertyLocation } from "@/lib/location";
import PropertyForm from "@/components/properties/PropertyForm";
import { PageHeader } from "@/components/ui";
import { updateProperty } from "../../actions";

export default async function EditPropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const org = await getOrganization();
  const property = await prisma.property.findFirst({ where: { id, organizationId: org.id } });
  if (!property) notFound();
  const loc = await getPropertyLocation(id);

  return (
    <div>
      <PageHeader title={`Edit ${property.name}`} />
      <PropertyForm
        action={updateProperty.bind(null, id)}
        cancelHref={`/properties/${id}`}
        submitLabel="Save changes"
        defaults={{
          name: property.name,
          address: property.address,
          city: property.city,
          state: property.state,
          zip: property.zip,
          propertyType: property.propertyType,
          totalSqFt: property.totalSqFt != null ? Number(property.totalSqFt) : null,
          lat: loc?.lat ?? null,
          lng: loc?.lng ?? null,
        }}
      />
    </div>
  );
}
