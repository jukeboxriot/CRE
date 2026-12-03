import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { criticalDatesToText } from "@/lib/critical-dates";
import { dateInput } from "@/lib/format";
import LeaseForm from "@/components/properties/LeaseForm";
import { PageHeader } from "@/components/ui";
import { updateLease } from "../../../../../../actions";

export default async function EditLeasePage({
  params,
}: {
  params: Promise<{ id: string; unitId: string; leaseId: string }>;
}) {
  const { id, unitId, leaseId } = await params;
  const org = await getOrganization();
  const lease = await prisma.lease.findFirst({
    where: { id: leaseId, unitId, unit: { propertyId: id, property: { organizationId: org.id } } },
    include: { unit: { include: { property: { select: { name: true } } } } },
  });
  if (!lease) notFound();
  return (
    <div>
      <PageHeader title={`Edit lease: ${lease.tenantName}`} sub={`${lease.unit.property.name} · Suite ${lease.unit.unitNumber}`} />
      <LeaseForm
        action={updateLease.bind(null, id, unitId, leaseId)}
        cancelHref={`/properties/${id}`}
        submitLabel="Save changes"
        defaults={{
          tenantName: lease.tenantName,
          leaseType: lease.leaseType,
          startDate: dateInput(lease.startDate),
          endDate: dateInput(lease.endDate),
          baseRent: Number(lease.baseRent),
          camEstimate: lease.camEstimate != null ? Number(lease.camEstimate) : null,
          taxEstimate: lease.taxEstimate != null ? Number(lease.taxEstimate) : null,
          insuranceEst: lease.insuranceEst != null ? Number(lease.insuranceEst) : null,
          percentageRent: lease.percentageRent,
          criticalDates: criticalDatesToText(lease.criticalDates),
          notes: lease.notes,
        }}
      />
    </div>
  );
}
