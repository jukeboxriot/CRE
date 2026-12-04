import Link from "next/link";
import { getOrganization } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { todayUtcMidnight } from "@/lib/accounting/dates";
import { fmtDate } from "@/lib/format";
import { Card, PageHeader } from "@/components/ui";
import { Field, Form, SelectField, SubmitButton } from "@/components/form";
import { M, ReconBadge, Table, td, tdr, th, thr } from "@/components/accounting/bits";
import { createRecon } from "../actions";

export default async function ReconList() {
  const org = await getOrganization();
  const properties = await prisma.property.findMany({ where: { organizationId: org.id }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const recons = await prisma.camReconciliation.findMany({
    where: { organizationId: org.id },
    include: { property: { select: { name: true } }, lines: { select: { balanceCents: true } }, _count: { select: { charges: true } } },
    orderBy: [{ year: "desc" }, { property: { name: "asc" } }],
  });
  const lastYear = todayUtcMidnight().getUTCFullYear() - 1;
  return (
    <div>
      <PageHeader title="CAM Reconciliation" sub="Year-end true-up of actual recoverable expenses (CAM, repairs, taxes, insurance) against the estimates each tenant was billed." />
      <Card className="mb-6">
        <Table testId="recon-list">
          <thead><tr><th className={th}>Property</th><th className={th}>Year</th><th className={th}>Status</th><th className={th}>Finalized</th><th className={th}>Billed</th><th className={thr}>Net due from tenants</th><th className={thr}>True-up charges</th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {recons.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-gray-500">No reconciliations yet.</td></tr>}
            {recons.map((r) => (
              <tr key={r.id} data-testid="recon-row">
                <td className={td}><Link href={`/accounting/cam-reconciliation/${r.id}`} className="font-medium text-blue-700 hover:underline">{r.property.name}</Link></td>
                <td className={td}>{r.year}</td>
                <td className={td}><ReconBadge status={r.status} /></td>
                <td className={td}>{r.finalizedAt ? fmtDate(r.finalizedAt) : "—"}</td>
                <td className={td}>{r.billedAt ? fmtDate(r.billedAt) : "—"}</td>
                <td className={tdr}>{r.lines.length ? <M c={r.lines.reduce((s, l) => s + l.balanceCents, 0)} /> : <span className="text-gray-400">open draft to see</span>}</td>
                <td className={tdr}>{r._count.charges || "—"}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      <Card className="max-w-2xl">
        <h2 className="mb-3 text-lg font-semibold">Start a reconciliation</h2>
        <Form action={createRecon}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SelectField label="Property" name="propertyId" required placeholder="Choose…" options={properties.map((p) => ({ value: p.id, label: p.name }))} />
            <Field label="Year" name="year" type="number" required defaultValue={lastYear} />
          </div>
          <SubmitButton pendingText="Starting…">Start reconciliation</SubmitButton>
        </Form>
      </Card>
    </div>
  );
}
