import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { hvacWhere, loadHvacRows, loadHvacFormContext, type HvacFilters as F } from "@/lib/hvac-queries";
import { PageHeader, btnPrimary, linkCls } from "@/components/ui";
import HvacTable from "@/components/hvac/HvacTable";
import HvacFilters from "@/components/hvac/HvacFilters";

export default async function PropertyHvacPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const org = await getOrganization();
  const property = await prisma.property.findFirst({ where: { id, organizationId: org.id }, select: { id: true, name: true } });
  if (!property) notFound();
  const filters: F = { equipmentClass: sp.equipmentClass, subtype: sp.subtype, status: sp.status, unitId: sp.unitId, q: sp.q };
  const [rows, total, ctx] = await Promise.all([
    loadHvacRows(hvacWhere(org.id, { ...filters, propertyId: id })),
    prisma.hvacUnit.count({ where: { propertyId: id } }),
    loadHvacFormContext(org.id, id),
  ]);
  const filtered = !!(filters.equipmentClass || filters.subtype || filters.status || filters.unitId || filters.q);
  return (
    <div>
      <p className="mb-2 text-sm"><Link href={`/properties/${id}`} className={linkCls}>← {property.name}</Link></p>
      <PageHeader
        title="HVAC inventory"
        sub={`${property.name} · ${filtered ? `${rows.length} of ${total}` : total} unit${total === 1 ? "" : "s"}`}
        actions={<Link href={`/properties/${id}/hvac/new`} className={btnPrimary}>Add unit</Link>}
      />
      <HvacFilters basePath={`/properties/${id}/hvac`} current={filters} suites={ctx.suites} />
      <HvacTable rows={rows} emptyText={total === 0 ? "No HVAC equipment recorded for this property yet." : "No HVAC units match these filters."} />
    </div>
  );
}
