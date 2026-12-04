import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { getPropertyLocation } from "@/lib/location";
import { leaseState, toNum, unitStatus } from "@/lib/calc";
import { CHARGE_KEYS } from "@/lib/charges";
import { readCriticalDates } from "@/lib/critical-dates";
import { chargesFor, summarizeProperty } from "@/lib/portfolio";
import { fmtDate, money, num, pct, titleCase } from "@/lib/format";
import { Badge, Card, PageHeader, Stat, btnPrimary, btnSecondary, linkCls } from "@/components/ui";
import { DeleteButton } from "@/components/form";
import { RecoveryPanel } from "@/components/properties/ChargeBreakdown";
import { OPEN_STATUSES, sortByUrgency } from "@/lib/work-orders";
import { loadChecklistStats } from "@/lib/checklist-queries";
import { ProgressBar, RunStatusBadge } from "@/components/checklists/bits";
import HvacSection from "@/components/hvac/HvacSection";
import { loadHvacRows } from "@/lib/hvac-queries";
import PhotoSection from "@/components/photos/PhotoSection";
import { OpenWorkOrdersTable } from "@/components/work-orders/OpenWorkOrdersTable";
import { deleteLease, deleteProperty, deleteUnit } from "../actions";
import { loadConversations, counterparty } from "@/lib/sms/queries";
import { fmtMessageTime } from "@/lib/sms/templates";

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
  const hvacRows = await loadHvacRows({ organizationId: org.id, propertyId: id });
  const checklistStats = await loadChecklistStats(org.id, id);
  const openWorkOrders = sortByUrgency(
    await prisma.workOrder.findMany({
      where: { propertyId: id, status: { in: OPEN_STATUSES } },
      include: { vendor: { select: { name: true } } },
    }),
  );
  const recentTexts = await loadConversations({ organizationId: org.id, propertyId: id, archivedAt: null }, 4);
  const textCount = await prisma.conversation.count({ where: { organizationId: org.id, propertyId: id } });
  const s = summarizeProperty(property);
  const ctx = s.recovery.ctx;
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
        <Stat label="Annual base rent" value={money(s.annualBaseRent)} sub={`Recoveries ${money(s.annualNnn)}/yr`} />
        <Stat label="Monthly gross occupancy cost" value={money(s.monthlyGross)} sub="Base + CAM + ins. + tax + repairs, active leases" />
      </div>

      <div className="mt-6">
        <RecoveryPanel r={s.recovery} editHref={`/properties/${id}/edit`} />
      </div>

      <Card className="mt-6" >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Open work orders</h2>
            <p className="text-sm text-gray-500">{openWorkOrders.length} open</p>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <Link href={`/work-orders?property=${id}&status=all`} className={linkCls}>View all</Link>
            <Link href={`/work-orders/new?propertyId=${id}`} className={btnPrimary}>New work order</Link>
          </div>
        </div>
        {openWorkOrders.length === 0 ? <p className="text-sm text-gray-500">No open work orders.</p> : <OpenWorkOrdersTable rows={openWorkOrders} />}
      </Card>

      <Card className="mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Recent checklists</h2>
            <p className="text-sm text-gray-500">
              {checklistStats.inProgress} in progress · {checklistStats.completed30} completed in the last 30 days
              {checklistStats.openFindings > 0 && <span className="text-red-700"> · {checklistStats.openFindings} failed item{checklistStats.openFindings === 1 ? "" : "s"} without a work order</span>}
            </p>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <Link href={`/checklists?property=${id}`} className={linkCls}>View all</Link>
            <Link href={`/checklists/new?propertyId=${id}`} className={btnPrimary}>Start checklist</Link>
          </div>
        </div>
        {checklistStats.recent.length === 0 ? (
          <p className="text-sm text-gray-500">No checklists yet for this property.</p>
        ) : (
          <table className="w-full text-sm" data-testid="property-checklists">
            <tbody className="divide-y divide-gray-100">
              {checklistStats.recent.map(({ run, p, findings }) => (
                <tr key={run.id}>
                  <td className="py-2 pr-2"><Link href={`/checklists/${run.id}`} className={`${linkCls} font-medium`}>{run.name}</Link>{run.unit && <span className="text-gray-500"> · Suite {run.unit.unitNumber}</span>}</td>
                  <td className="py-2 pr-2"><RunStatusBadge completedAt={run.completedAt} done={p.done} /></td>
                  <td className="py-2 pr-2"><ProgressBar done={p.done} total={p.total} failed={p.failed} /></td>
                  <td className="py-2 text-right text-xs">{p.failed ? <span className="text-red-700">{p.failed} failed{findings ? ` · ${findings} no WO` : ""}</span> : <span className="text-gray-400">no failures</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card className="mt-6" data-testid="property-texts">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Text messages</h2>
            <p className="text-sm text-gray-500">{textCount} conversation{textCount === 1 ? "" : "s"} with tenants and vendors</p>
          </div>
          <Link href={`/properties/${id}/messages`} className={btnSecondary}>Open messages</Link>
        </div>
        {recentTexts.length === 0 ? (
          <p className="text-sm text-gray-500">No texts yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100 text-sm">
            {recentTexts.map((c) => {
              const last = c.messages[c.messages.length - 1];
              const who = counterparty(c);
              return (
                <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <Link href={`/properties/${id}/messages?c=${c.id}`} className="min-w-0 flex-1 truncate">
                    <span className="font-medium text-gray-900">{who.name}</span>
                    <span className="text-gray-500">{c.workOrder ? ` · ${c.workOrder.title}` : ""}</span>
                    <span className="ml-2 text-gray-600">{last ? `${last.direction === "OUTBOUND" ? "You: " : ""}${last.body}` : ""}</span>
                  </Link>
                  <span className="whitespace-nowrap text-xs text-gray-500">{last ? fmtMessageTime(last.createdAt) : ""}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <HvacSection propertyId={id} rows={hvacRows} />

      <PhotoSection
        title="Photos"
        where={{ organizationId: org.id, propertyId: id, hvacUnitId: null }} // unit pictures live on each HVAC unit
        target={{ propertyId: id }}
        units={property.units.map((u) => ({ id: u.id, label: `Suite ${u.unitNumber}${u.name ? ` · ${u.name}` : ""}` }))}
        newestFirst
        showStage
        emptyText="No photos yet. Drop some below to document the property. Pictures of HVAC equipment are kept on each unit."
      />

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
                        <th className="px-3 py-2 text-right">Share</th>
                        <th className="px-3 py-2 text-right">CAM</th>
                        <th className="px-3 py-2 text-right">Ins.</th>
                        <th className="px-3 py-2 text-right">Tax</th>
                        <th className="px-3 py-2 text-right">Repairs</th>
                        <th className="px-3 py-2 text-right">Gross / mo</th>
                        <th className="px-3 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {u.leases.map((l) => {
                        const st = leaseState(l, now);
                        const cds = readCriticalDates(l.criticalDates);
                        const c = chargesFor(l, u, ctx, now);
                        return (
                          <tr key={l.id} className="align-top">
                            <td className="px-5 py-3">
                              <Link href={`/properties/${id}/units/${u.id}/leases/${l.id}`} className="font-medium text-blue-700 hover:underline">{l.tenantName}</Link>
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
                            <td className="px-3 py-3 text-right">{money(c.base)}</td>
                            <td className="px-3 py-3 text-right text-gray-600">{(c.share.ratio * 100).toFixed(1)}%</td>
                            {CHARGE_KEYS.map((k) => {
                              const line = c.lines[k];
                              return (
                                <td
                                  key={k}
                                  className="px-3 py-3 text-right"
                                  title={line.capped ? `Capped: ${money(line.uncappedMonthly)} before cap` : line.method === "FIXED" ? "Fixed amount" : line.method === "NOT_CHARGED" ? "Not charged" : "Pro rata"}
                                >
                                  {line.method === "NOT_CHARGED" ? <span className="text-gray-400">—</span> : money(line.monthly)}
                                  {line.capped && <span className="ml-1 text-xs font-medium text-amber-700">cap</span>}
                                  {line.method === "FIXED" && <span className="ml-1 text-xs text-gray-400">fx</span>}
                                </td>
                              );
                            })}
                            <td className="px-3 py-3 text-right font-semibold" title={`Base ${money(c.base)} + recoveries ${money(c.recoveriesMonthly)}`}>
                              {money(c.grossMonthly)}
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
