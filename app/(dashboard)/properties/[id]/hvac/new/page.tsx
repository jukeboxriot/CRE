import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { loadHvacFormContext } from "@/lib/hvac-queries";
import { isHvacClass, isHvacSubtype } from "@/lib/hvac";
import HvacUnitForm from "@/components/hvac/HvacUnitForm";
import { PageHeader } from "@/components/ui";
import { createHvacUnit } from "../../../../hvac/actions";

export default async function NewHvacPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const org = await getOrganization();
  const property = await prisma.property.findFirst({ where: { id, organizationId: org.id }, select: { name: true } });
  if (!property) notFound();
  const ctx = await loadHvacFormContext(org.id, id);
  const subtype = isHvacSubtype(sp.subtype) ? sp.subtype : undefined;
  return (
    <div>
      <PageHeader title="Add HVAC unit" sub={property.name} />
      <HvacUnitForm
        action={createHvacUnit.bind(null, id)}
        suites={ctx.suites}
        suggestedTags={ctx.suggestedTags}
        defaults={{ equipmentClass: isHvacClass(sp.equipmentClass) ? sp.equipmentClass : undefined, subtype, tag: subtype ? ctx.suggestedTags[subtype] : undefined, unitId: ctx.suites.some((s) => s.id === sp.unitId) ? sp.unitId : undefined }}
        cancelHref={`/properties/${id}/hvac`}
        submitLabel="Add unit"
      />
    </div>
  );
}
