import Link from "next/link";
import { getOrganization } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { rentRoll } from "@/lib/accounting/service";
import { agingReport, noiReport, varianceReport } from "@/lib/accounting/reports";
import { isoDay, todayUtcMidnight, yearStart } from "@/lib/accounting/dates";
import { fmtCents } from "@/lib/accounting/money";
import { PageHeader, Stat, Card } from "@/components/ui";
import { M, ReconBadge, SectionLink, Table, td, tdr, th, thr } from "@/components/accounting/bits";

export default async function AccountingOverview() {
  const org = await getOrganization();
  const today = todayUtcMidnight();
  const year = today.getUTCFullYear();
  const f = { from: yearStart(year), to: today, by: "year" as const, asOf: today };
  const [rr, noi, variance, aging, recons] = await Promise.all([
    rentRoll(prisma, org.id, today),
    noiReport(org.id, f),
    // Budget vs actual through the last closed month (the current month's invoices aren't in yet).
    varianceReport(org.id, { ...f, to: today.getUTCMonth() === 0 ? today : new Date(Date.UTC(year, today.getUTCMonth(), 0)) }),
    agingReport(org.id, f),
    prisma.camReconciliation.findMany({ where: { organizationId: org.id }, include: { property: { select: { name: true } } }, orderBy: [{ year: "desc" }, { property: { name: "asc" } }] }),
  ]);
  const t = rr.totals;
  const delinquent = aging.rows.filter((r) => r.aging.oldestDaysPastDue > 30 && r.aging.balanceCents > 0);
  const over90 = aging.totals.d90plus;

  return (
    <div>
      <PageHeader title="Accounting" sub={`${org.name} · year to date through ${today.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })}`} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="acct-kpis">
        <Stat label="YTD income (billed)" value={fmtCents(noi.totals.incomeCents, { noCents: true })} sub={`${fmtCents(noi.totals.baseRentCents, { noCents: true })} base rent`} />
        <Stat label="YTD operating expenses" value={fmtCents(noi.totals.expensesCents, { noCents: true })} sub={<>Budget through last month {fmtCents(variance.totals.budgetCents, { noCents: true })} · <M c={variance.totals.varianceCents} tone="variance" /> {variance.totals.varianceCents >= 0 ? "under" : "over"}</>} />
        <Stat label="YTD NOI" value={<span data-testid="kpi-noi">{fmtCents(noi.totals.noiCents, { noCents: true })}</span>} sub={noi.totals.incomeCents ? `${((noi.totals.noiCents / noi.totals.incomeCents) * 100).toFixed(1)}% margin` : undefined} />
        <Stat label="Receivables" value={<span className={aging.totals.balanceCents > 0 ? "text-red-600" : undefined} data-testid="kpi-ar">{fmtCents(aging.totals.balanceCents, { noCents: true })}</span>} sub={`${fmtCents(over90, { noCents: true })} over 90 days · ${delinquent.length} delinquent`} />
        <Stat label="Occupancy (sq ft)" value={`${(t.occupancy * 100).toFixed(1)}%`} sub={`${t.occupiedUnits} of ${t.units} units · ${t.occupiedSqFt.toLocaleString()} of ${t.totalSqFt.toLocaleString()} sq ft`} />
        <Stat label="Annual base rent" value={fmtCents(t.baseAnnualCents, { noCents: true })} sub={t.avgRentPsf != null ? `$${t.avgRentPsf.toFixed(2)}/sq ft average` : undefined} />
        <Stat label="WALT" value={t.waltYearsByRent != null ? `${t.waltYearsByRent.toFixed(1)} yrs` : "—"} sub={`By rent · ${t.waltYearsBySqFt?.toFixed(1) ?? "—"} yrs by sq ft`} />
        <Stat label="Expiring ≤ 12 months" value={t.expiringUnits} sub="Leases in force" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <SectionLink href="/accounting/budgets" title="Budgets" testId="link-budgets">Annual operating budgets by GL category, budget vs actual, copy forward.</SectionLink>
        <SectionLink href="/accounting/rent-rolls" title="Rent Rolls" testId="link-rent-rolls">Portfolio or property rent roll as of any date, occupancy and WALT, CSV.</SectionLink>
        <SectionLink href="/accounting/reporting" title="Reporting" testId="link-reporting">Operating statement, NOI, budget variance, lease expirations, AR aging.</SectionLink>
        <SectionLink href="/accounting/cam-reconciliation" title="CAM Reconciliation" testId="link-cam">Year-end recoveries per tenant with gross-up, caps, admin fees and statements.</SectionLink>
        <SectionLink href="/accounting/receivables" title="Receivables" testId="link-receivables">Record payments, post monthly charges, delinquency.</SectionLink>
        <SectionLink href="/accounting/expenses" title="Expenses" testId="link-expenses">Actual operating expenses, including completed work order costs.</SectionLink>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-lg font-semibold">NOI by property (YTD)</h2>
          <Table testId="overview-noi">
            <thead><tr><th className={th}>Property</th><th className={thr}>Income</th><th className={thr}>Expenses</th><th className={thr}>NOI</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {noi.rows.map((r) => (
                <tr key={r.propertyId}><td className={td}>{r.name}</td><td className={tdr}><M c={r.incomeCents} /></td><td className={tdr}><M c={r.expensesCents} /></td><td className={tdr}><M c={r.noiCents} strong /></td></tr>
              ))}
            </tbody>
          </Table>
        </Card>
        <Card>
          <h2 className="mb-3 text-lg font-semibold">CAM reconciliations</h2>
          {recons.length === 0 ? (
            <p className="text-sm text-gray-500">None yet. <Link href="/accounting/cam-reconciliation" className="text-blue-700 hover:underline">Start one</Link>.</p>
          ) : (
            <Table>
              <thead><tr><th className={th}>Property</th><th className={th}>Year</th><th className={th}>Status</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {recons.map((r) => (
                  <tr key={r.id}><td className={td}><Link href={`/accounting/cam-reconciliation/${r.id}`} className="text-blue-700 hover:underline">{r.property.name}</Link></td><td className={td}>{r.year}</td><td className={td}><ReconBadge status={r.status} /></td></tr>
                ))}
              </tbody>
            </Table>
          )}
          {delinquent.length > 0 && (
            <>
              <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-700">Delinquent tenants (over 30 days)</h3>
              <ul className="space-y-1 text-sm" data-testid="overview-delinquent">
                {delinquent.map((r) => (
                  <li key={r.leaseId} className="flex justify-between"><span>{r.tenantName} <span className="text-gray-500">· {r.propertyName}</span></span><M c={r.aging.balanceCents} /></li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-gray-500"><Link href={`/accounting/reporting?report=aging&asOf=${isoDay(today)}`} className="text-blue-700 hover:underline">AR aging report</Link></p>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
