import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { leaseState } from "@/lib/calc";
import { computeLeaseCharges, propertyContext } from "@/lib/charges";
import { readCriticalDates } from "@/lib/critical-dates";
import { fmtDate, money, num, titleCase } from "@/lib/format";
import { Badge, Card, PageHeader, Stat, btnPrimary, linkCls } from "@/components/ui";
import { DeleteButton } from "@/components/form";
import { ChargeBreakdown } from "@/components/properties/ChargeBreakdown";
import { deleteLease } from "../../../../../actions";

const tone = { active: "green", upcoming: "blue", expired: "gray" } as const;

export default async function LeaseDetailPage({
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
  const { unit } = lease;
  const ctx = propertyContext(unit.property);
  const charges = computeLeaseCharges(lease, unit.sqFt, ctx);
  const state = leaseState(lease);
  const cds = readCriticalDates(lease.criticalDates);
  const sqFt = unit.sqFt != null ? Number(unit.sqFt) : 0;

  return (
    <div>
      <p className="mb-2 text-sm"><Link href={`/properties/${id}`} className={linkCls}>← {unit.property.name}</Link></p>
      <PageHeader
        title={lease.tenantName}
        sub={
          <>
            Suite {unit.unitNumber}{unit.name ? ` · ${unit.name}` : ""}{sqFt ? ` · ${num(sqFt)} sq ft` : ""}{" "}
            <Badge tone={tone[state]}>{titleCase(state)}</Badge> <Badge>{lease.leaseType === "NNN" ? "NNN" : titleCase(lease.leaseType)}</Badge>
            {lease.percentageRent && <> <Badge tone="amber">% rent</Badge></>}
          </>
        }
        actions={
          <>
            <Link href={`/properties/${id}/units/${unitId}/leases/${leaseId}/edit`} className={btnPrimary}>Edit lease</Link>
            <DeleteButton action={deleteLease.bind(null, id, unitId, leaseId)} confirmMessage={`Delete the lease for ${lease.tenantName}?`} label="Delete lease" />
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Term" value={<span className="text-lg">{fmtDate(lease.startDate)} – {lease.endDate ? fmtDate(lease.endDate) : "open-ended"}</span>} />
        <Stat label="Pro rata share" value={`${(charges.share.ratio * 100).toFixed(2)}%`} sub={charges.share.source === "override" ? "Manual override" : charges.share.source === "sqft" ? "Unit sq ft ÷ GLA" : "Unknown"} />
        <Stat label="Gross / month" value={money(charges.grossMonthly)} sub={`${money(charges.grossMonthly * 12)} / year`} />
        <Stat label="Recoveries / month" value={money(charges.recoveriesMonthly)} sub={charges.capLossMonthly > 0 ? `Caps cost landlord ${money(charges.capLossMonthly)}/mo` : "No cap impact"} />
      </div>

      <Card className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">Monthly charge breakdown</h2>
        <ChargeBreakdown charges={charges} ctx={ctx} unitSqFt={sqFt} />
      </Card>

      {(cds.length > 0 || lease.notes) && (
        <Card className="mt-6">
          {cds.length > 0 && (
            <>
              <h2 className="mb-2 text-lg font-semibold">Critical dates</h2>
              <ul className="mb-4 space-y-1 text-sm">
                {cds.map((d, i) => (
                  <li key={i}><span className="text-gray-500">{fmtDate(new Date(`${d.date}T00:00:00Z`))}</span> — {d.label}</li>
                ))}
              </ul>
            </>
          )}
          {lease.notes && (
            <>
              <h2 className="mb-1 text-lg font-semibold">Notes</h2>
              <p className="text-sm text-gray-700">{lease.notes}</p>
            </>
          )}
        </Card>
      )}
    </div>
  );
}
