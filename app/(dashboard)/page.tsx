import Link from "next/link";
import { getOrganization } from "@/lib/org";
import { loadProperties, summarizePortfolio } from "@/lib/portfolio";
import { monthlyGross } from "@/lib/calc";
import { fmtDate, money, num, pct, titleCase } from "@/lib/format";
import { Badge, Card, PageHeader, Stat, btnPrimary, linkCls } from "@/components/ui";

export default async function DashboardPage() {
  const org = await getOrganization();
  const properties = await loadProperties(org.id);
  const s = summarizePortfolio(properties);
  const occ = s.sqftOccupancy;

  return (
    <div>
      <PageHeader
        title="Portfolio Dashboard"
        sub={org.name}
        actions={
          <Link href="/properties/new" className={btnPrimary}>
            Add property
          </Link>
        }
      />

      {s.propertyCount === 0 ? (
        <Card>
          <p className="text-gray-600">
            No properties yet. <Link href="/properties/new" className={linkCls}>Add your first property</Link> to see portfolio KPIs.
          </p>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <Stat label="Properties" value={num(s.propertyCount)} />
            <Stat label="Units" value={num(s.unitCount)} sub={`${s.occupiedUnits} occupied · ${s.unitCount - s.occupiedUnits} vacant`} />
            <Stat
              label="Occupancy (sq ft)"
              value={occ.total ? pct(occ.ratio) : "—"}
              sub={
                occ.total
                  ? `${num(occ.occupied)} of ${num(occ.total)} sq ft${occ.complete ? "" : " (units with area)"}`
                  : "No unit areas entered"
              }
            />
            <Stat label="Annual base rent" value={money(s.annualBaseRent)} sub="Active leases" />
            <Stat label="Annual NNN recoveries" value={money(s.annualNnn)} sub="CAM + tax + insurance estimates" />
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 xl:grid-cols-2">
            <Card>
              <h2 className="mb-1 text-lg font-semibold">Leases expiring in 12 months</h2>
              <p className="mb-4 text-sm text-gray-500">{s.expiring.length} lease{s.expiring.length === 1 ? "" : "s"}</p>
              {s.expiring.length === 0 ? (
                <p className="text-sm text-gray-500">Nothing expiring in the next 12 months.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase text-gray-500">
                    <tr>
                      <th className="pb-2">Tenant</th>
                      <th className="pb-2">Property / suite</th>
                      <th className="pb-2">Expires</th>
                      <th className="pb-2 text-right">Gross / mo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {s.expiring.map((l) => (
                      <tr key={l.id}>
                        <td className="py-2 font-medium">{l.tenantName}</td>
                        <td className="py-2">
                          <Link href={`/properties/${l.property.id}`} className={linkCls}>{l.property.name}</Link>
                          <span className="text-gray-500"> · {l.unit.unitNumber}</span>
                        </td>
                        <td className="py-2">{fmtDate(l.endDate!)}</td>
                        <td className="py-2 text-right">{money(monthlyGross(l))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>

            <Card>
              <h2 className="mb-1 text-lg font-semibold">Upcoming critical dates</h2>
              <p className="mb-4 text-sm text-gray-500">Next 12 months</p>
              {s.criticalDates.length === 0 ? (
                <p className="text-sm text-gray-500">No critical dates recorded.</p>
              ) : (
                <ul className="divide-y divide-gray-100 text-sm">
                  {s.criticalDates.slice(0, 12).map((d, i) => (
                    <li key={i} className="flex items-start justify-between gap-4 py-2">
                      <div>
                        <div className="font-medium">{d.label}</div>
                        <div className="text-gray-500">
                          {d.lease.tenantName} ·{" "}
                          <Link href={`/properties/${d.property.id}`} className={linkCls}>{d.property.name}</Link> · {d.unit.unitNumber}
                        </div>
                      </div>
                      <div className="whitespace-nowrap text-gray-700">{fmtDate(new Date(`${d.date}T00:00:00Z`))}</div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card className="mt-6">
            <h2 className="mb-1 text-lg font-semibold">Vacant units</h2>
            <p className="mb-4 text-sm text-gray-500">{s.vacant.length} unit{s.vacant.length === 1 ? "" : "s"} without an active lease</p>
            {s.vacant.length === 0 ? (
              <p className="text-sm text-gray-500">Fully leased.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-gray-500">
                  <tr>
                    <th className="pb-2">Property</th>
                    <th className="pb-2">Suite</th>
                    <th className="pb-2">Type</th>
                    <th className="pb-2 text-right">Sq ft</th>
                    <th className="pb-2 pl-6">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {s.vacant.map(({ unit, property, status }) => (
                    <tr key={unit.id}>
                      <td className="py-2"><Link href={`/properties/${property.id}`} className={linkCls}>{property.name}</Link></td>
                      <td className="py-2">{unit.unitNumber}{unit.name ? ` · ${unit.name}` : ""}</td>
                      <td className="py-2">{unit.unitType ? titleCase(unit.unitType) : "—"}</td>
                      <td className="py-2 text-right">{unit.sqFt ? num(Number(unit.sqFt)) : "—"}</td>
                      <td className="py-2 pl-6">
                        {status === "upcoming" ? <Badge tone="blue">Lease upcoming</Badge> : <Badge tone="red">Vacant</Badge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
