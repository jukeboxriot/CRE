import Link from "next/link";
import { agingReport, type Filters } from "@/lib/accounting/reports";
import { BUCKETS, BUCKET_LABELS } from "@/lib/accounting/ar";
import { Badge } from "@/components/ui";
import { M, Table, td, tdr, th, thr } from "@/components/accounting/bits";

type P = { orgId: string; f: Filters };

export async function AgingTable({ orgId, f, showAll = false }: P & { showAll?: boolean }) {
  const a = await agingReport(orgId, f);
  const rows = showAll ? a.rows : a.rows.filter((r) => r.aging.balanceCents !== 0);
  return (
    <Table testId="aging-table">
      <thead><tr><th className={th}>Tenant</th><th className={th}>Property · suite</th>{BUCKETS.map((b) => <th key={b} className={thr}>{BUCKET_LABELS[b]}</th>)}<th className={thr}>Balance</th><th className={thr}>Oldest</th></tr></thead>
      <tbody className="divide-y divide-gray-100">
        {rows.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-gray-500">Nothing outstanding.</td></tr>}
        {rows.map((r) => (
          <tr key={r.leaseId} data-testid="aging-row">
            <td className={td}><Link href={`/accounting/receivables?leaseId=${r.leaseId}`} className="font-medium text-blue-700 hover:underline">{r.tenantName}</Link>{r.aging.oldestDaysPastDue > 30 && r.aging.balanceCents > 0 && <span className="ml-2"><Badge tone="red">Delinquent</Badge></span>}</td>
            <td className={td}>{r.propertyName} · {r.unitNumber}</td>
            {BUCKETS.map((b) => <td key={b} className={tdr}>{r.aging.buckets[b] ? <M c={r.aging.buckets[b]} noCents={false} /> : <span className="text-gray-300">—</span>}</td>)}
            <td className={tdr}><M c={r.aging.balanceCents} noCents={false} strong /></td>
            <td className={tdr}>{r.aging.open.length ? `${r.aging.oldestDaysPastDue} d` : r.aging.balanceCents < 0 ? "credit" : ""}</td>
          </tr>
        ))}
      </tbody>
      <tfoot className="border-t-2 border-gray-300 font-semibold">
        <tr data-testid="aging-total"><td className={td} colSpan={2}>Total</td>{BUCKETS.map((b) => <td key={b} className={tdr}><M c={a.totals[b]} noCents={false} /></td>)}<td className={tdr}><M c={a.totals.balanceCents} noCents={false} /></td><td /></tr>
      </tfoot>
    </Table>
  );
}

