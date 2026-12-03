import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { getPropertyLocation } from "@/lib/location";
import { leaseState, monthlyBase, monthlyGross, monthlyNnn, toNum, unitStatus } from "@/lib/calc";
import { readCriticalDates } from "@/lib/critical-dates";
import { summarizeProperty } from "@/lib/portfolio";
import { fmtDate, money, num, pct, titleCase } from "@/lib/format";
import { Badge, Card, PageHeader, Stat, btnPrimary, btnSecondary, linkCls } from "@/components/ui";
import { DeleteButton } from "@/components/form";
import { deleteLease, deleteProperty, deleteUnit } from "../actions";

const leaseTone = { active: "green", upcoming: "blue", expired: "gray" } as const;

export default async function PropertyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const org = await getOrganization();
  const property = await prisma.property.findFirst({
    where: { id, organizationId: org.id },
    include: { units: { orderBy: { unitNumber: "asc" }, include: { leases: { orderBy: { startDate: "desc" } } } } },
  });
  if (!property) notFound();
  const loc = await getPropertyLocation(id);
  const s = summarizeProperty(property);
  const now = new Date();

  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/properties" className={linkCls}>← Properties</Link></p>
      <PageHeader
        title={property.name}
        sub={
          <>
            {property.address}, {property.city}, {property.state} {property.zip}{" "}
            <Badge tone="blue">{titleCase(property.propertyType)}</Badge>
            {loc && (
              <span className="ml-3 text-sm text-gray-500">
                {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
              </span>
            )}
          </>
        }
        actions={
          <>
            <Link href={`/properties/${id}/edit`} className={btnSecondary}>Edit property</Link>
            <DeleteButton
              action={deleteProperty.bind(null, id)}
              confirmMessage={`Delete ${property.name}, all of its units and leases? This can't be undone.`}
              label="Delete property"
            />
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Units" value={s.unitCount} />
        <Stat
          label={`Occupancy (${s.occupancy.basis === "sqft" ? "sq ft" : "units"})`}
          value={s.unitCount ? pct(s.occupancy.ratio) : "—"}
          sub={s.unitCount ? `${num(s.occupancy.occupied)} of ${num(s.occupancy.total)} ${s.occupancy.basis === "sqft" ? "sq ft" : "units"}` : undefined}
        />
        <Stat label="Annual base rent" value={money(s.annualBaseRent)} sub={`NNN recoveries ${money(s.annualNnn)}/yr`} />
        <Stat label="Monthly gross occupancy cost" value={money(s.monthlyGross)} sub="Active leases, all units" />
      </div>

      <div className="mt-8 mb-3 flex items-center justify-between">
        <h2 className="text-xl font-semibold">Units &amp; leases</h2>
        <Link href={`/properties/${id}/units/new`} className={btnPrimary}>Add unit</Link>
      </div>

      {property.units.length === 0 && (
        <Card><p className="text-sm text-gray-600">No units yet. Add the first unit to start tracking leases.</p></Card>
      )}

      <div className="space-y-4">
        {property.units.map((u) => {
          const status = unitStatus(u.leases, now);
          return (
            <Card key={u.id} className="p-0">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-4">
                <div>
                  <div className="flex items-center gap-3">
                    <h3 className="text-lg font-semibold">Suite {u.unitNumber}{u.name ? ` · ${u.name}` : ""}</h3>
                    {status === "occupied" && <Badge tone="green">Occupied</Badge>}
                    {status === "upcoming" && <Badge tone="blue">Lease upcoming</Badge>}
                    {status === "vacant" && <Badge tone="red">Vacant</Badge>}
                  </div>
                  <div className="mt-0.5 text-sm text-gray-500">
                    {u.unitType ? titleCase(u.unitType) : "Unit"}
                    {u.sqFt ? ` · ${num(toNum(u.sqFt))} sq ft` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-4 text-sm">
                  <Link href={`/properties/${id}/units/${u.id}/leases/new`} className={linkCls}>Add lease</Link>
                  <Link href={`/properties/${id}/units/${u.id}/edit`} className={linkCls}>Edit unit</Link>
                  <DeleteButton
                    action={deleteUnit.bind(null, id, u.id)}
                    confirmMessage={`Delete suite ${u.unitNumber} and its ${u.leases.length} lease(s)?`}
                    label="Delete unit"
                  />
                </div>
              </div>

              {u.leases.length === 0 ? (
                <p className="px-5 py-4 text-sm text-gray-500">No leases on this unit.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                      <tr>
                        <th className="px-5 py-2">Tenant</th>
                        <th className="px-3 py-2">Term</th>
                        <th className="px-3 py-2 text-right">Base / mo</th>
                        <th className="px-3 py-2 text-right">CAM</th>
                        <th className="px-3 py-2 text-right">Tax</th>
                        <th className="px-3 py-2 text-right">Ins.</th>
                        <th className="px-3 py-2 text-right">Gross / mo</th>
                        <th className="px-3 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {u.leases.map((l) => {
                        const st = leaseState(l, now);
                        const cds = readCriticalDates(l.criticalDates);
                        return (
                          <tr key={l.id} className="align-top">
                            <td className="px-5 py-3">
                              <div className="font-medium">{l.tenantName}</div>
                              <div className="mt-1 flex flex-wrap gap-1">
                                <Badge tone={leaseTone[st]}>{titleCase(st)}</Badge>
                                <Badge>{l.leaseType === "NNN" ? "NNN" : titleCase(l.leaseType)}</Badge>
                                {l.percentageRent && <Badge tone="amber">% rent</Badge>}
                              </div>
                              {cds.length > 0 && (
                                <ul className="mt-2 space-y-0.5 text-xs text-gray-500">
                                  {cds.map((d, i) => (
                                    <li key={i}>
                                      {fmtDate(new Date(`${d.date}T00:00:00Z`))} — {d.label}
                                    </li>
                                  ))}
                                </ul>
                              )}
                              {l.notes && <p className="mt-2 max-w-sm text-xs italic text-gray-500">{l.notes}</p>}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3">
                              {fmtDate(l.startDate)} – {l.endDate ? fmtDate(l.endDate) : "open-ended"}
                            </td>
                            <td className="px-3 py-3 text-right">{money(monthlyBase(l))}</td>
                            <td className="px-3 py-3 text-right">{l.camEstimate != null ? money(toNum(l.camEstimate)) : "—"}</td>
                            <td className="px-3 py-3 text-right">{l.taxEstimate != null ? money(toNum(l.taxEstimate)) : "—"}</td>
                            <td className="px-3 py-3 text-right">{l.insuranceEst != null ? money(toNum(l.insuranceEst)) : "—"}</td>
                            <td className="px-3 py-3 text-right font-semibold" title={`Base ${money(monthlyBase(l))} + NNN ${money(monthlyNnn(l))}`}>
                              {money(monthlyGross(l))}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right">
                              <div className="flex flex-col items-end gap-1">
                                <Link href={`/properties/${id}/units/${u.id}/leases/${l.id}/edit`} className={linkCls}>Edit</Link>
                                <DeleteButton
                                  action={deleteLease.bind(null, id, u.id, l.id)}
                                  confirmMessage={`Delete the lease for ${l.tenantName}?`}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
