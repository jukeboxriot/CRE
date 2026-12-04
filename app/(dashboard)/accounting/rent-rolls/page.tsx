import Link from "next/link";
import { getOrganization } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { rentRoll } from "@/lib/accounting/service";
import { parseFilters } from "@/lib/accounting/reports";
import { isoDay } from "@/lib/accounting/dates";
import { fmtCents } from "@/lib/accounting/money";
import { fmtDate } from "@/lib/format";
import { Card, PageHeader, Stat } from "@/components/ui";
import { CsvLink, FilterBar, M, RentStatusBadge, Table } from "@/components/accounting/bits";

// Compact cells: this table has 14 columns.
const th = "px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500";
const thr = "px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wide text-gray-500";
const td = "px-2 py-1.5";
const tdr = "px-2 py-1.5 text-right tabular-nums whitespace-nowrap";

export default async function RentRollPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const org = await getOrganization();
  const f = parseFilters(sp);
  const properties = await prisma.property.findMany({ where: { organizationId: org.id }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const rr = await rentRoll(prisma, org.id, f.asOf, f.propertyId);
  const t = rr.totals;
  const multi = !f.propertyId;
  const groups = multi ? properties.map((p) => ({ p, rows: rr.rows.filter((r) => r.propertyId === p.id) })).filter((g) => g.rows.length) : [{ p: properties.find((p) => p.id === f.propertyId)!, rows: rr.rows }];
  const asOfLabel = fmtDate(f.asOf);

  return (
    <div>
      <PageHeader
        title="Rent Roll"
        sub={`${f.propertyId ? properties.find((p) => p.id === f.propertyId)?.name : "Portfolio"} as of ${asOfLabel}`}
        actions={<CsvLink report="rent-roll" params={{ asOf: isoDay(f.asOf), propertyId: f.propertyId }} />}
      />
      <FilterBar properties={properties} values={{ propertyId: f.propertyId, asOf: isoDay(f.asOf) }} fields={["property", "asOf"]} />

      <div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-5" data-testid="rr-totals">
        <Stat label="Occupancy" value={<span data-testid="rr-occupancy">{(t.occupancy * 100).toFixed(1)}%</span>} sub={`${t.occupiedSqFt.toLocaleString()} of ${t.totalSqFt.toLocaleString()} sq ft · ${t.occupiedUnits}/${t.units} units`} />
        <Stat label="Annual base rent" value={<span data-testid="rr-annual">{fmtCents(t.baseAnnualCents, { noCents: true })}</span>} sub={`${fmtCents(t.baseMonthlyCents, { noCents: true })} / month`} />
        <Stat label="Avg rent / sq ft" value={t.avgRentPsf != null ? `$${t.avgRentPsf.toFixed(2)}` : "—"} sub="Occupied, annual" />
        <Stat label="WALT" value={<span data-testid="rr-walt">{t.waltYearsByRent != null ? `${t.waltYearsByRent.toFixed(2)} yrs` : "—"}</span>} sub={`by rent · ${t.waltYearsBySqFt?.toFixed(2) ?? "—"} yrs by sq ft`} />
        <Stat label="Vacant / expiring" value={`${t.vacantUnits} / ${t.expiringUnits}`} sub="Units vacant · leases ending ≤ 12 months" />
      </div>

      <Card>
        <Table className="text-xs" testId="rent-roll">
          <thead>
            <tr>
              <th className={th}>Suite</th><th className={th}>Tenant</th><th className={thr}>Sq ft</th><th className={th}>Lease start</th><th className={th}>Lease end</th>
              <th className={thr}>Base rent / mo</th><th className={thr}>Base rent / yr</th><th className={thr}>Rent / sq ft</th><th className={thr}>CAM/NNN est. / mo</th><th className={thr}>Tax est. / mo</th><th className={thr}>Ins. est. / mo</th>
              <th className={thr}>Security deposit</th><th className={th}>Next escalation</th><th className={th}>Status</th>
            </tr>
          </thead>
          {groups.map(({ p, rows }) => {
            const sub = rows.filter((r) => r.lease);
            const sum = (fn: (r: (typeof rows)[number]) => number) => sub.reduce((s, r) => s + fn(r), 0);
            return (
              <tbody key={p.id} className="divide-y divide-gray-100">
                {multi && (
                  <tr className="bg-gray-50"><td colSpan={14} className="px-3 py-2 text-sm font-semibold"><Link href={`/accounting/rent-rolls?propertyId=${p.id}&asOf=${isoDay(f.asOf)}`} className="hover:underline">{p.name}</Link></td></tr>
                )}
                {rows.map((r) => (
                  <tr key={r.unitId} data-testid="rr-row" data-status={r.status} className={r.status === "vacant" ? "text-gray-500" : undefined}>
                    <td className={td}>{r.unitNumber}{r.unitName ? <span className="block text-gray-400">{r.unitName}</span> : null}</td>
                    <td className={`${td} min-w-[10rem]`}>
                      {r.lease ? (
                        <Link href={`/properties/${r.propertyId}/units/${r.unitId}/leases/${r.lease.id}`} className="font-medium text-blue-700 hover:underline">{r.lease.tenantName}</Link>
                      ) : (
                        <span className="italic">Vacant{r.upcoming ? ` — leased to ${r.upcoming.tenantName} from ${fmtDate(r.upcoming.startDate)}` : ""}</span>
                      )}
                      {r.lease && r.lease.leaseType !== "NNN" && <span className="ml-1 text-gray-400">({r.lease.leaseType.replace("_", " ").toLowerCase()})</span>}
                    </td>
                    <td className={tdr}>{r.sqFt?.toLocaleString() ?? "—"}</td>
                    <td className={`${td} whitespace-nowrap`}>{r.lease ? fmtDate(r.lease.startDate) : ""}</td>
                    <td className={`${td} whitespace-nowrap`}>{r.lease ? (r.lease.endDate ? fmtDate(r.lease.endDate) : "Open") : ""}</td>
                    <td className={tdr}>{r.lease ? <M c={r.baseMonthlyCents} noCents={false} /> : ""}</td>
                    <td className={tdr}>{r.lease ? <M c={r.baseAnnualCents} /> : ""}</td>
                    <td className={tdr}>{r.rentPsf != null ? `$${r.rentPsf.toFixed(2)}` : ""}</td>
                    <td className={tdr}>{r.lease ? <M c={r.lease.camMonthlyCents} noCents={false} /> : ""}</td>
                    <td className={tdr}>{r.lease ? <M c={r.lease.taxMonthlyCents} noCents={false} /> : ""}</td>
                    <td className={tdr}>{r.lease ? <M c={r.lease.insuranceMonthlyCents} noCents={false} /> : ""}</td>
                    <td className={tdr}>{r.lease?.securityDepositCents != null ? <M c={r.lease.securityDepositCents} /> : ""}</td>
                    <td className={`${td} whitespace-nowrap`}>{r.nextEscalation ? <>{fmtDate(new Date(`${r.nextEscalation.date}T00:00:00Z`))}<span className="block text-gray-400">{r.nextEscalation.label}</span></> : ""}</td>
                    <td className={td}><RentStatusBadge status={r.status} /></td>
                  </tr>
                ))}
                {multi && (
                  <tr className="font-medium text-gray-700">
                    <td className={td} colSpan={2}>Subtotal · {sub.length}/{rows.length} occupied</td>
                    <td className={tdr}>{rows.reduce((s, r) => s + (r.sqFt ?? 0), 0).toLocaleString()}</td>
                    <td colSpan={2} />
                    <td className={tdr}><M c={sum((r) => r.baseMonthlyCents)} /></td>
                    <td className={tdr}><M c={sum((r) => r.baseAnnualCents)} /></td>
                    <td />
                    <td className={tdr}><M c={sum((r) => r.lease!.camMonthlyCents)} /></td>
                    <td className={tdr}><M c={sum((r) => r.lease!.taxMonthlyCents)} /></td>
                    <td className={tdr}><M c={sum((r) => r.lease!.insuranceMonthlyCents)} /></td>
                    <td className={tdr}><M c={sum((r) => r.lease!.securityDepositCents ?? 0)} /></td>
                    <td colSpan={2} />
                  </tr>
                )}
              </tbody>
            );
          })}
          <tfoot className="border-t-2 border-gray-300 font-semibold">
            <tr data-testid="rr-total-row">
              <td className={td} colSpan={2}>Total · {t.occupiedUnits} occupied, {t.vacantUnits} vacant</td>
              <td className={tdr}>{t.totalSqFt.toLocaleString()}</td>
              <td colSpan={2} />
              <td className={tdr}><M c={t.baseMonthlyCents} /></td>
              <td className={tdr}><M c={t.baseAnnualCents} /></td>
              <td className={tdr}>{t.avgRentPsf != null ? `$${t.avgRentPsf.toFixed(2)}` : ""}</td>
              <td className={tdr}><M c={t.camMonthlyCents} /></td>
              <td className={tdr}><M c={t.taxMonthlyCents} /></td>
              <td className={tdr}><M c={t.insuranceMonthlyCents} /></td>
              <td className={tdr}><M c={t.securityDepositCents} /></td>
              <td className={td} colSpan={2}>WALT {t.waltYearsByRent?.toFixed(2) ?? "—"} yrs</td>
            </tr>
          </tfoot>
        </Table>
        <p className="mt-3 text-xs text-gray-500">
          Estimates are this month&apos;s billed CAM (incl. repairs), tax and insurance from the {f.asOf.getUTCFullYear()} budget and each lease&apos;s charge terms. Expiring = lease ends within 12 months of the as-of date. WALT weights remaining term by annual base rent (open-ended leases excluded).
        </p>
      </Card>
    </div>
  );
}
