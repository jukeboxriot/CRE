import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { hvacWhere, loadHvacRows, suiteLabel, type HvacFilters as F } from "@/lib/hvac-queries";
import { PageHeader, Stat } from "@/components/ui";
import HvacTable from "@/components/hvac/HvacTable";
import HvacFilters from "@/components/hvac/HvacFilters";
import { HVAC_SUBTYPES, SUBTYPE_LABEL } from "@/lib/hvac";

export default async function PortfolioHvacPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const org = await getOrganization();
  const filters: F = { propertyId: sp.propertyId, equipmentClass: sp.equipmentClass, subtype: sp.subtype, status: sp.status, unitId: sp.unitId, q: sp.q };
  const [rows, properties, all, suites] = await Promise.all([
    loadHvacRows(hvacWhere(org.id, filters)),
    prisma.property.findMany({ where: { organizationId: org.id }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.hvacUnit.groupBy({ by: ["subtype"], where: { organizationId: org.id, status: { not: "REMOVED" } }, _count: true }),
    // suite filter only makes sense once a property is picked
    sp.propertyId ? prisma.unit.findMany({ where: { propertyId: sp.propertyId, property: { organizationId: org.id } }, orderBy: { unitNumber: "asc" }, select: { id: true, unitNumber: true, name: true } }) : Promise.resolve([]),
  ]);
  const count = (s: string) => all.find((a) => a.subtype === s)?._count ?? 0;
  return (
    <div>
      <PageHeader title="HVAC inventory" sub="Every A/C and hood ventilation unit across the portfolio" />
      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-5">
        {HVAC_SUBTYPES.map((s) => <Stat key={s} label={SUBTYPE_LABEL[s]} value={String(count(s))} />)}
      </div>
      <HvacFilters basePath="/hvac" current={filters} properties={properties} suites={sp.propertyId ? suites.map((u) => ({ id: u.id, label: suiteLabel(u) })) : undefined} />
      <HvacTable rows={rows} showProperty />
    </div>
  );
}
