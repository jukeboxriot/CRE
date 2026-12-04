import Link from "next/link";
import { getOrganization } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { parseFilters } from "@/lib/accounting/reports";
import { ageReceivables } from "@/lib/accounting/ar";
import { isoDay, todayIso } from "@/lib/accounting/dates";
import { fmtDate, titleCase } from "@/lib/format";
import { Card, PageHeader } from "@/components/ui";
import { DeleteButton, Field, Form, SelectField, SubmitButton } from "@/components/form";
import { CsvLink, FilterBar, M, Table, td, tdr, th, thr } from "@/components/accounting/bits";
import { AgingTable } from "@/components/accounting/AgingTable";
import { deletePayment, postCharges, recordPayment } from "../actions";

export default async function ReceivablesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const org = await getOrganization();
  const f = parseFilters(sp);
  const properties = await prisma.property.findMany({ where: { organizationId: org.id }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const leases = await prisma.lease.findMany({
    where: { property: { organizationId: org.id }, ...(f.propertyId ? { propertyId: f.propertyId } : {}) },
    include: { property: { select: { name: true } }, unit: { select: { unitNumber: true } } },
    orderBy: [{ property: { name: "asc" } }, { tenantName: "asc" }],
  });
  const selected = sp.leaseId ? await prisma.lease.findFirst({ where: { id: sp.leaseId, property: { organizationId: org.id } }, include: { property: true, unit: true, charges: { orderBy: [{ dueDate: "desc" }, { type: "asc" }] }, payments: { orderBy: { date: "desc" } } } }) : null;
  const aging = selected ? ageReceivables(selected.charges, selected.payments, f.asOf) : null;
  const recent = await prisma.payment.findMany({ where: { organizationId: org.id, ...(f.propertyId ? { propertyId: f.propertyId } : {}) }, include: { lease: { select: { tenantName: true } }, property: { select: { name: true } } }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 12 });
  const now = todayIso();
  const month = now.slice(0, 7);

  return (
    <div>
      <PageHeader title="Receivables" sub={`Tenant balances as of ${fmtDate(f.asOf)}`} actions={<CsvLink report="aging" params={{ asOf: isoDay(f.asOf), propertyId: f.propertyId }} />} />
      {sp.posted !== undefined && <div role="status" className="mb-4 rounded-md border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800">Posted {sp.posted} new charge{sp.posted === "1" ? "" : "s"} for {sp.month}. Charges already posted for that month were left as they were.</div>}
      {sp.paid && <div role="status" className="mb-4 rounded-md border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800">Payment recorded.</div>}
      <FilterBar properties={properties} values={{ propertyId: f.propertyId, asOf: isoDay(f.asOf) }} fields={["property", "asOf"]} hidden={sp.leaseId ? { leaseId: sp.leaseId } : undefined} />

      <Card className="mb-6">
        <h2 className="mb-3 text-lg font-semibold">Aging</h2>
        <AgingTable orgId={org.id} f={f} />
      </Card>

      {selected && aging && (
        <Card className="mb-6" data-testid="ledger">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">
              Ledger · {selected.tenantName} <span className="text-sm font-normal text-gray-500">{selected.property.name} · Suite {selected.unit.unitNumber}</span>
            </h2>
            <div className="text-sm">Balance <M c={aging.balanceCents} noCents={false} strong /> · billed <M c={aging.billedCents} /> · paid <M c={aging.paidCents} /></div>
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Table className="text-xs">
              <thead><tr><th className={th}>Due</th><th className={th}>Charge</th><th className={thr}>Amount</th><th className={thr}>Open</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {selected.charges.slice(0, 60).map((c) => {
                  const open = aging.open.find((o) => o.chargeId === c.id);
                  return (
                    <tr key={c.id}><td className={td}>{fmtDate(c.dueDate)}</td><td className={td}>{titleCase(c.type)}{c.description ? <span className="block text-gray-500">{c.description}</span> : null}</td><td className={tdr}><M c={c.amountCents} noCents={false} /></td><td className={tdr}>{open ? <span className="text-red-600"><M c={open.openCents} noCents={false} /></span> : ""}</td></tr>
                  );
                })}
              </tbody>
            </Table>
            <Table className="text-xs">
              <thead><tr><th className={th}>Paid</th><th className={th}>Method / ref</th><th className={thr}>Amount</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {selected.payments.slice(0, 40).map((p) => (
                  <tr key={p.id}><td className={td}>{fmtDate(p.date)}</td><td className={td}>{p.method?.toUpperCase() ?? ""} {p.reference}</td><td className={tdr}><M c={p.amountCents} noCents={false} /></td></tr>
                ))}
              </tbody>
            </Table>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-lg font-semibold">Record a payment</h2>
          <Form action={recordPayment}>
            <SelectField label="Tenant" name="leaseId" required placeholder="Choose…" defaultValue={selected?.id} options={leases.map((l) => ({ value: l.id, label: `${l.tenantName} · ${l.property.name} ${l.unit.unitNumber}` }))} />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Date received" name="date" type="date" required defaultValue={now} />
              <Field label="Amount (USD)" name="amount" required placeholder="5000.00" />
              <SelectField label="Method" name="method" placeholder="—" options={["ach", "check", "wire", "card"].map((m) => ({ value: m, label: m.toUpperCase() }))} />
              <Field label="Reference" name="reference" placeholder="Check # / ACH trace" />
            </div>
            <SubmitButton pendingText="Recording…">Record payment</SubmitButton>
          </Form>
        </Card>
        <Card>
          <h2 className="mb-1 text-lg font-semibold">Post monthly charges</h2>
          <p className="mb-3 text-sm text-gray-600">Bills base rent plus CAM, repairs, tax and insurance estimates to every lease in force on the 1st, from that year&apos;s budget. Safe to repeat: months already posted are skipped.</p>
          <Form action={postCharges}>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="month" className="mb-1 block text-sm font-medium text-gray-700">Month *</label>
                <input id="month" name="month" type="month" defaultValue={month} className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm" />
              </div>
              <SelectField label="Property" name="propertyId" placeholder="All properties" options={properties.map((p) => ({ value: p.id, label: p.name }))} />
            </div>
            <SubmitButton pendingText="Posting…">Post charges</SubmitButton>
          </Form>
        </Card>
      </div>

      <Card className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">Recent payments</h2>
        <Table testId="recent-payments">
          <thead><tr><th className={th}>Date</th><th className={th}>Tenant</th><th className={th}>Property</th><th className={th}>Method / ref</th><th className={thr}>Amount</th><th className={th} /></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {recent.map((p) => (
              <tr key={p.id}>
                <td className={td}>{fmtDate(p.date)}</td>
                <td className={td}><Link href={`/accounting/receivables?leaseId=${p.leaseId}`} className="text-blue-700 hover:underline">{p.lease.tenantName}</Link></td>
                <td className={td}>{p.property.name}</td>
                <td className={td}>{p.method?.toUpperCase() ?? ""} {p.reference}</td>
                <td className={tdr}><M c={p.amountCents} noCents={false} /></td>
                <td className={tdr}><DeleteButton action={deletePayment.bind(null, p.id)} confirmMessage="Delete this payment?" /></td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
