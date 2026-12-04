import Link from "next/link";
import { getOrganization } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { agingReport, expirationsReport, noiReport, operatingReport, parseFilters, varianceReport } from "@/lib/accounting/reports";
import { isoDay } from "@/lib/accounting/dates";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge, Card, PageHeader } from "@/components/ui";
import { CsvLink, FilterBar, M, Table, td, tdr, th, thr } from "@/components/accounting/bits";
import { AgingTable } from "@/components/accounting/AgingTable";

const REPORTS = [
  { key: "operating", label: "Operating statement" },
  { key: "noi", label: "NOI by property" },
  { key: "variance", label: "Budget variance" },
  { key: "expirations", label: "Lease expirations" },
  { key: "aging", label: "AR aging / delinquency" },
] as const;
type ReportKey = (typeof REPORTS)[number]["key"];

export default async function ReportingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const report: ReportKey = (REPORTS.find((r) => r.key === sp.report)?.key ?? "operating") as ReportKey;
  const org = await getOrganization();
  const f = parseFilters(sp);
  const properties = await prisma.property.findMany({ where: { organizationId: org.id }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const params = { from: isoDay(f.from), to: isoDay(f.to), asOf: isoDay(f.asOf), propertyId: f.propertyId, by: f.by };
  const pointInTime = report === "expirations" || report === "aging";
  const scope = f.propertyId ? properties.find((p) => p.id === f.propertyId)?.name : "All properties";
  const qs = (k: string) => {
    const q = new URLSearchParams({ report: k });
    for (const [a, b] of Object.entries(params)) if (b) q.set(a, b);
    return `/accounting/reporting?${q}`;
  };

  return (
    <div>
      <PageHeader
        title="Reporting"
        sub={`${scope} · ${pointInTime ? `as of ${fmtDate(f.asOf)}` : `${fmtDate(f.from)} – ${fmtDate(f.to)}`}`}
        actions={<CsvLink report={report} params={params} />}
      />
      <div className="mb-4 flex flex-wrap gap-2 print:hidden" data-testid="report-tabs">
        {REPORTS.map((r) => (
          <Link key={r.key} href={qs(r.key)} className={cn("rounded-full px-3 py-1 text-sm", r.key === report ? "bg-gray-900 text-white" : "bg-white text-gray-700 shadow-sm hover:bg-gray-100")}>
            {r.label}
          </Link>
        ))}
      </div>
      <FilterBar
        properties={properties}
        values={params}
        hidden={{ report }}
        fields={pointInTime ? ["property", "asOf"] : report === "operating" ? ["property", "from", "to", "by"] : ["property", "from", "to"]}
      />
      {report === "operating" && <Operating orgId={org.id} f={f} />}
      {report === "noi" && <Noi orgId={org.id} f={f} />}
      {report === "variance" && <Variance orgId={org.id} f={f} />}
      {report === "expirations" && <Expirations orgId={org.id} f={f} />}
      {report === "aging" && <AgingView orgId={org.id} f={f} />}
    </div>
  );
}

type P = { orgId: string; f: ReturnType<typeof parseFilters> };

async function Operating({ orgId, f }: P) {
  const s = await operatingReport(orgId, f);
  const row = (l: (typeof s.income)[number], strong = false, testId?: string) => (
    <tr key={l.key} className={strong ? "font-semibold" : undefined} data-testid={testId}>
      <td className={cn(td, "sticky left-0 bg-white whitespace-nowrap", !strong && "pl-6")}>{l.label}</td>
      {s.periods.map((p) => <td key={p.key} className={tdr}><M c={l.byPeriod[p.key]} /></td>)}
      <td className={cn(tdr, "font-semibold")}><M c={l.totalCents} /></td>
    </tr>
  );
  return (
    <Card>
      <h2 className="mb-1 text-lg font-semibold">Operating statement</h2>
      <p className="mb-3 text-xs text-gray-500">Accrual basis: income is what was billed to tenants (by due date); expenses are recorded operating expenses.</p>
      <Table className="text-xs" testId="operating-statement">
        <thead><tr><th className={cn(th, "sticky left-0 bg-white")}>Line</th>{s.periods.map((p) => <th key={p.key} className={thr}>{p.label}</th>)}<th className={thr}>Total</th></tr></thead>
        <tbody className="divide-y divide-gray-100">
          <tr><td colSpan={s.periods.length + 2} className="px-3 pt-3 text-xs font-bold uppercase text-gray-600">Income</td></tr>
          {s.income.map((l) => row(l))}
          {row(s.totalIncome, true, "total-income")}
          <tr><td colSpan={s.periods.length + 2} className="px-3 pt-4 text-xs font-bold uppercase text-gray-600">Operating expenses</td></tr>
          {s.expenses.map((l) => row(l))}
          {row(s.totalExpenses, true, "total-expenses")}
        </tbody>
        <tfoot className="border-t-2 border-gray-300">{row(s.noi, true, "noi-row")}</tfoot>
      </Table>
    </Card>
  );
}

async function Noi({ orgId, f }: P) {
  const n = await noiReport(orgId, f);
  return (
    <Card>
      <h2 className="mb-3 text-lg font-semibold">Net operating income by property</h2>
      <Table testId="noi-table">
        <thead><tr><th className={th}>Property</th><th className={thr}>Base rent</th><th className={thr}>Recoveries &amp; other</th><th className={thr}>Total income</th><th className={thr}>Operating expenses</th><th className={thr}>NOI</th><th className={thr}>Margin</th></tr></thead>
        <tbody className="divide-y divide-gray-100">
          {n.rows.map((r) => (
            <tr key={r.propertyId}>
              <td className={td}>{r.name}</td><td className={tdr}><M c={r.baseRentCents} /></td><td className={tdr}><M c={r.otherIncomeCents} /></td><td className={tdr}><M c={r.incomeCents} /></td><td className={tdr}><M c={r.expensesCents} /></td><td className={tdr}><M c={r.noiCents} strong /></td><td className={tdr}>{r.marginPct == null ? "—" : `${(r.marginPct * 100).toFixed(1)}%`}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-gray-300 font-semibold">
          <tr data-testid="noi-total"><td className={td}>Total</td><td className={tdr}><M c={n.totals.baseRentCents} /></td><td className={tdr}><M c={n.totals.otherIncomeCents} /></td><td className={tdr}><M c={n.totals.incomeCents} /></td><td className={tdr}><M c={n.totals.expensesCents} /></td><td className={tdr}><M c={n.totals.noiCents} /></td><td className={tdr}>{n.totals.incomeCents ? `${((n.totals.noiCents / n.totals.incomeCents) * 100).toFixed(1)}%` : "—"}</td></tr>
        </tfoot>
      </Table>
    </Card>
  );
}

async function Variance({ orgId, f }: P) {
  const v = await varianceReport(orgId, f);
  return (
    <Card>
      <h2 className="mb-1 text-lg font-semibold">Budget variance</h2>
      <p className="mb-3 text-xs text-gray-500">Budget for every month the range touches (whole months) vs expenses recorded in the range. Variance = budget − actual; green is under budget.</p>
      <Table testId="variance-table">
        <thead><tr><th className={th}>Category</th><th className={th}>Type</th><th className={thr}>Budget</th><th className={thr}>Actual</th><th className={thr}>Variance</th><th className={thr}>%</th></tr></thead>
        <tbody className="divide-y divide-gray-100">
          {v.rows.map((r) => (
            <tr key={r.key}><td className={td}>{r.label}</td><td className={td}>{r.recoverable ? <Badge tone="blue">Recoverable</Badge> : <Badge>Non-recoverable</Badge>}</td><td className={tdr}><M c={r.budgetCents} /></td><td className={tdr}><M c={r.actualCents} /></td><td className={tdr}><M c={r.varianceCents} tone="variance" /></td><td className={tdr}>{r.variancePct == null ? "—" : `${(r.variancePct * 100).toFixed(1)}%`}</td></tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-gray-300 font-semibold">
          <tr data-testid="variance-total"><td className={td} colSpan={2}>Total</td><td className={tdr}><M c={v.totals.budgetCents} /></td><td className={tdr}><M c={v.totals.actualCents} /></td><td className={tdr}><M c={v.totals.varianceCents} tone="variance" /></td><td className={tdr}>{v.totals.budgetCents ? `${((v.totals.varianceCents / v.totals.budgetCents) * 100).toFixed(1)}%` : "—"}</td></tr>
        </tfoot>
      </Table>
    </Card>
  );
}

async function Expirations({ orgId, f }: P) {
  const e = await expirationsReport(orgId, f);
  return (
    <div className="space-y-6">
      <Card>
        <h2 className="mb-3 text-lg font-semibold">Lease expiration schedule</h2>
        <Table testId="expirations-table">
          <thead><tr><th className={th}>Year</th><th className={thr}>Leases</th><th className={thr}>Sq ft</th><th className={thr}>% of GLA</th><th className={thr}>Cumulative</th><th className={thr}>Annual base rent</th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {e.schedule.map((r) => (
              <tr key={r.label} className={r.count ? undefined : "text-gray-400"}><td className={td}>{r.label}</td><td className={tdr}>{r.count}</td><td className={tdr}>{r.sqFt.toLocaleString()}</td><td className={tdr}>{(r.pctOfGla * 100).toFixed(1)}%</td><td className={tdr}>{r.cumulativePct == null ? "" : `${(r.cumulativePct * 100).toFixed(1)}%`}</td><td className={tdr}><M c={r.baseAnnualCents} /></td></tr>
            ))}
          </tbody>
        </Table>
      </Card>
      <Card>
        <h2 className="mb-3 text-lg font-semibold">Upcoming expirations</h2>
        <Table testId="expirations-detail">
          <thead><tr><th className={th}>Expires</th><th className={th}>Tenant</th><th className={th}>Property</th><th className={th}>Suite</th><th className={thr}>Sq ft</th><th className={thr}>Annual base rent</th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {e.detail.map((r) => (
              <tr key={r.unitId}><td className={td}>{fmtDate(r.lease!.endDate!)} {r.status === "expiring" && <Badge tone="amber">≤ 12 mo</Badge>}</td><td className={td}><Link href={`/properties/${r.propertyId}/units/${r.unitId}/leases/${r.lease!.id}`} className="text-blue-700 hover:underline">{r.lease!.tenantName}</Link></td><td className={td}>{r.propertyName}</td><td className={td}>{r.unitNumber}</td><td className={tdr}>{r.sqFt?.toLocaleString()}</td><td className={tdr}><M c={r.baseAnnualCents} /></td></tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

async function AgingView(p: P) {
  return (
    <Card>
      <h2 className="mb-1 text-lg font-semibold">AR aging / delinquency</h2>
      <p className="mb-3 text-xs text-gray-500">Payments apply to the oldest open charges first. Buckets are days past the due date. Delinquent = anything over 30 days. <Link href="/accounting/receivables" className="text-blue-700 hover:underline">Record a payment</Link>.</p>
      <AgingTable {...p} />
    </Card>
  );
}
