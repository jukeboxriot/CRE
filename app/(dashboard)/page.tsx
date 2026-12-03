import Link from "next/link";
import { getOrganization } from "@/lib/org";
import { loadProperties, summarizePortfolio } from "@/lib/portfolio";
import { fmtDate, money, num, pct, titleCase } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { loadChecklistStats } from "@/lib/checklist-queries";
import { ProgressBar, RunStatusBadge } from "@/components/checklists/bits";
import { OPEN_STATUSES, isOverdue, sortByUrgency } from "@/lib/work-orders";
import { OpenWorkOrdersTable } from "@/components/work-orders/OpenWorkOrdersTable";
import { Badge, Card, PageHeader, Stat, btnPrimary, linkCls } from "@/components/ui";

export default async function DashboardPage() {
  const org = await getOrganization();
  const properties = await loadProperties(org.id);
  const s = summarizePortfolio(properties);
  const occ = s.sqftOccupancy;
  const openWos = sortByUrgency(
    await prisma.workOrder.findMany({
      where: { organizationId: org.id, status: { in: OPEN_STATUSES } },
      include: { property: { select: { id: true, name: true } }, vendor: { select: { name: true } } },
    }),
  );
  const checklistStats = await loadChecklistStats(org.id);
  const woOverdue = openWos.filter((w) => isOverdue(w)).length;
  const woUrgent = openWos.filter((w) => w.priority === "HIGH" || w.priority === "EMERGENCY").length;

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
            <Stat
              label="Annual NNN recoveries"
              value={money(s.annualNnn)}
              sub={s.expensesAnnual > 0 ? `of ${money(s.expensesAnnual)} budgeted · ${money(s.unrecoveredAnnual)} unrecovered` : "CAM + insurance + taxes + repairs billed"}
            />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3" data-testid="wo-stats">
            <Link href="/work-orders" className="block"><Stat label="Open work orders" value={num(openWos.length)} sub="Not completed or cancelled" /></Link>
            <Link href="/work-orders?status=overdue" className="block"><Stat label="Overdue work orders" value={<span className={woOverdue ? "text-red-600" : undefined}>{num(woOverdue)}</span>} sub="Past deadline" /></Link>
            <Link href="/work-orders?priority=EMERGENCY" className="block"><Stat label="Urgent work orders" value={<span className={woUrgent ? "text-orange-600" : undefined}>{num(woUrgent)}</span>} sub="High + emergency priority" /></Link>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3" data-testid="checklist-stats">
            <Link href="/checklists?status=open" className="block"><Stat label="Checklists in progress" value={num(checklistStats.inProgress)} sub="Started, not completed" /></Link>
            <Link href="/checklists?status=completed" className="block"><Stat label="Completed (30 days)" value={num(checklistStats.completed30)} sub="Inspections and maintenance checks" /></Link>
            <Link href="/checklists" className="block"><Stat label="Failed items w/o work order" value={<span className={checklistStats.openFindings ? "text-red-600" : undefined}>{num(checklistStats.openFindings)}</span>} sub="Findings nobody has actioned" /></Link>
          </div>

          <Card className="mt-6">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold">Work orders needing attention</h2>
                <p className="text-sm text-gray-500">Overdue first, then by priority and deadline</p>
              </div>
              <Link href="/work-orders" className={linkCls}>View all</Link>
            </div>
            {openWos.length === 0 ? <p className="text-sm text-gray-500">No open work orders.</p> : <OpenWorkOrdersTable rows={openWos.slice(0, 6)} showProperty />}
          </Card>

          <Card className="mt-6">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold">Recent checklists</h2>
                <p className="text-sm text-gray-500">Latest runs across the portfolio</p>
              </div>
              <Link href="/checklists" className={linkCls}>View all</Link>
            </div>
            {checklistStats.recent.length === 0 ? (
              <p className="text-sm text-gray-500">No checklists yet. <Link href="/checklists/new" className={linkCls}>Start one</Link>.</p>
            ) : (
              <table className="w-full text-sm" data-testid="dashboard-checklists">
                <tbody className="divide-y divide-gray-100">
                  {checklistStats.recent.map(({ run, p, findings }) => (
                    <tr key={run.id}>
                      <td className="py-2 pr-2"><Link href={`/checklists/${run.id}`} className={`${linkCls} font-medium`}>{run.name}</Link></td>
                      <td className="py-2 pr-2 text-gray-600">{run.property?.name}</td>
                      <td className="py-2 pr-2"><RunStatusBadge completedAt={run.completedAt} done={p.done} /></td>
                      <td className="py-2 pr-2"><ProgressBar done={p.done} total={p.total} failed={p.failed} /></td>
                      <td className="py-2 text-right text-xs">{p.failed ? <span className="text-red-700">{p.failed} failed{findings ? ` · ${findings} no WO` : ""}</span> : <span className="text-gray-400">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card className="mt-8">
            <h2 className="mb-1 text-lg font-semibold">Expense recovery by property</h2>
            <p className="mb-4 text-sm text-gray-500">Annual budgeted operating expenses vs. what active leases are billed (CAM, insurance, taxes, repairs)</p>
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-gray-500">
                <tr>
                  <th className="pb-2">Property</th>
                  <th className="pb-2 text-right">Budgeted expenses</th>
                  <th className="pb-2 text-right">Billed to tenants</th>
                  <th className="pb-2 text-right">Unrecovered</th>
                  <th className="pb-2 pl-6">Why</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {s.perProperty.map(({ property, summary }) => {
                  const r = summary.recovery;
                  return (
                    <tr key={property.id}>
                      <td className="py-2"><Link href={`/properties/${property.id}`} className={linkCls}>{property.name}</Link></td>
                      <td className="py-2 text-right">{r.expensesAnnual ? money(r.expensesAnnual) : "—"}</td>
                      <td className="py-2 text-right">{r.expensesAnnual ? `${money(r.recoveredAnnual)} (${pct(r.recoveredAnnual / r.expensesAnnual)})` : "—"}</td>
                      <td className="py-2 text-right">{r.expensesAnnual ? money(r.unrecoveredAnnual) : "—"}</td>
                      <td className="py-2 pl-6 text-xs text-gray-500">
                        {r.expensesAnnual ? `vacancy ${money(r.vacancyLossAnnual)} · caps ${money(r.capLossAnnual)} · other ${money(r.otherAnnual)}` : "No budget entered"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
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
                        <td className="py-2 text-right">{money(l.charges.grossMonthly)}</td>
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
