import { getOrganization } from "@/lib/org";
import { loadWorkOrderFormOptions } from "@/lib/work-order-options";
import WorkOrderForm from "@/components/work-orders/WorkOrderForm";
import { PageHeader } from "@/components/ui";
import { createWorkOrder } from "../actions";

export default async function NewWorkOrderPage({ searchParams }: { searchParams: Promise<{ propertyId?: string; unitId?: string }> }) {
  const sp = await searchParams;
  const org = await getOrganization();
  const opts = await loadWorkOrderFormOptions(org.id);
  const propertyId = opts.properties.some((p) => p.id === sp.propertyId) ? sp.propertyId : undefined;
  return (
    <div>
      <PageHeader title="New work order" />
      <WorkOrderForm
        action={createWorkOrder}
        cancelHref={propertyId ? `/properties/${propertyId}` : "/work-orders"}
        submitLabel="Create work order"
        defaults={{ propertyId, unitId: sp.unitId }}
        {...opts}
      />
    </div>
  );
}
