import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { numOrNull } from "@/lib/calc";
import { propertyContext } from "@/lib/charges";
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
    include: { unit: { include: { property: { include: { units: { select: { sqFt: true } } } } } } },
  });
  if (!lease) notFound();
  const ctx = propertyContext(lease.unit.property);
  return (
    <div>
      <PageHeader title={`Edit lease: ${lease.tenantName}`} sub={`${lease.unit.property.name} · Suite ${lease.unit.unitNumber}`} />
      <LeaseForm
        action={updateLease.bind(null, id, unitId, leaseId)}
        cancelHref={`/properties/${id}/units/${unitId}/leases/${leaseId}`}
        submitLabel="Save changes"
        shareInfo={{ unitSqFt: lease.unit.sqFt != null ? Number(lease.unit.sqFt) : null, gla: ctx.gla, budgetTotal: ctx.budgetTotal }}
        defaults={{
          tenantName: lease.tenantName,
          leaseType: lease.leaseType,
          startDate: dateInput(lease.startDate),
          endDate: dateInput(lease.endDate),
          baseRent: numOrNull(lease.baseRent),
          proRataOverridePct: numOrNull(lease.proRataOverridePct),
          camMethod: lease.camMethod,
          camFixedMonthly: numOrNull(lease.camFixedMonthly),
          insuranceMethod: lease.insuranceMethod,
          insuranceFixedMonthly: numOrNull(lease.insuranceFixedMonthly),
          taxMethod: lease.taxMethod,
          taxFixedMonthly: numOrNull(lease.taxFixedMonthly),
          repairMethod: lease.repairMethod,
          repairFixedMonthly: numOrNull(lease.repairFixedMonthly),
          camCapType: lease.camCapType,
          camCapAmount: numOrNull(lease.camCapAmount),
          camCapIncreasePct: numOrNull(lease.camCapIncreasePct),
          camCapBaseYear: lease.camCapBaseYear,
          repairCapAnnual: numOrNull(lease.repairCapAnnual),
          percentageRent: lease.percentageRent,
          securityDeposit: lease.securityDeposit?.toString() ?? null,
          criticalDates: criticalDatesToText(lease.criticalDates),
          notes: lease.notes,
        }}
      />
    </div>
  );
}
