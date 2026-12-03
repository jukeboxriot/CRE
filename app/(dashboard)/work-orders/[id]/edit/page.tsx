import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { getWorkOrderPin } from "@/lib/location";
import { dateInput } from "@/lib/format";
import { numOrNull } from "@/lib/calc";
import { loadWorkOrderFormOptions } from "@/lib/work-order-options";
import WorkOrderForm from "@/components/work-orders/WorkOrderForm";
import { PageHeader } from "@/components/ui";
import { updateWorkOrder } from "../../actions";

export default async function EditWorkOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const org = await getOrganization();
  const wo = await prisma.workOrder.findFirst({ where: { id, organizationId: org.id } });
  if (!wo) notFound();
  const [opts, pin] = await Promise.all([loadWorkOrderFormOptions(org.id), getWorkOrderPin(id)]);
  return (
    <div>
      <PageHeader title={`Edit work order`} sub={wo.title} />
      <WorkOrderForm
        action={updateWorkOrder.bind(null, id)}
        cancelHref={`/work-orders/${id}`}
        submitLabel="Save changes"
        defaults={{
          propertyId: wo.propertyId,
          unitId: wo.unitId,
          hvacUnitId: wo.hvacUnitId,
          title: wo.title,
          description: wo.description,
          category: wo.category,
          status: wo.status,
          priority: wo.priority,
          vendorId: wo.vendorId,
          assignedToId: wo.assignedToId,
          nteAmount: numOrNull(wo.nteAmount),
          dueDate: dateInput(wo.dueDate),
          scheduledDate: dateInput(wo.scheduledDate),
          vendorResponseDeadline: dateInput(wo.vendorResponseDeadline),
          locationDescription: wo.locationDescription,
          lat: pin?.lat ?? null,
          lng: pin?.lng ?? null,
        }}
        {...opts}
      />
    </div>
  );
}
