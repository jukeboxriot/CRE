import Link from "next/link";
import { getOrganization } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { parseFilters } from "@/lib/accounting/reports";
import { CATEGORY, GL_CATEGORIES, categoryLabel } from "@/lib/accounting/categories";
import { isoDay, todayIso } from "@/lib/accounting/dates";
import { Badge, Card, PageHeader } from "@/components/ui";
import { CheckboxField, DeleteButton, Field, Form, SelectField, SubmitButton } from "@/components/form";
import { CsvLink, FilterBar, M, Table, td, tdr, th, thr } from "@/components/accounting/bits";
import { fmtDate } from "@/lib/format";
import { createExpense, deleteExpense } from "../actions";

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const org = await getOrganization();
  const f = parseFilters(sp);
  const properties = await prisma.property.findMany({ where: { organizationId: org.id }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const vendors = await prisma.vendor.findMany({ where: { organizationId: org.id }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const category = sp.category && (GL_CATEGORIES as readonly string[]).includes(sp.category) ? sp.category : undefined;
  const where = { organizationId: org.id, date: { gte: f.from, lte: f.to }, ...(f.propertyId ? { propertyId: f.propertyId } : {}), ...(category ? { category: category as (typeof GL_CATEGORIES)[number] } : {}) };
  const [expenses, total] = await Promise.all([
    prisma.expense.findMany({ where, include: { property: { select: { name: true } }, vendor: { select: { name: true } }, workOrder: { select: { id: true, title: true } } }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 300 }),
    prisma.expense.aggregate({ where, _sum: { amountCents: true }, _count: true }),
  ]);
  const params = { from: isoDay(f.from), to: isoDay(f.to), propertyId: f.propertyId };

  return (
    <div>
      <PageHeader title="Expenses" sub="Actual operating expenses. They feed budget vs actual, the operating statement and CAM reconciliation pools." actions={<CsvLink report="expenses" params={params} />} />
      {sp.added && <div role="status" className="mb-4 rounded-md border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800">Expense recorded.</div>}
      <FilterBar properties={properties} values={{ ...params }} fields={["property", "from", "to"]} hidden={category ? { category } : undefined} />
      <Card className="mb-6">
        <p className="mb-3 text-sm text-gray-600">
          {total._count} expenses · <strong><M c={total._sum.amountCents ?? 0} noCents={false} /></strong>
          {expenses.length < total._count && ` (showing the latest ${expenses.length})`}
        </p>
        <Table testId="expenses-table">
          <thead><tr><th className={th}>Date</th><th className={th}>Property</th><th className={th}>Category</th><th className={th}>Description</th><th className={th}>Vendor</th><th className={th}>Recoverable</th><th className={thr}>Amount</th><th className={th} /></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {expenses.map((e) => (
              <tr key={e.id} data-testid="expense-row">
                <td className={td}>{fmtDate(e.date)}</td>
                <td className={td}>{e.property.name}</td>
                <td className={td}>{categoryLabel(e.category)}</td>
                <td className={td}>
                  {e.description}
                  {e.workOrder && <Link href={`/work-orders/${e.workOrder.id}`} className="ml-2 text-xs text-blue-700 hover:underline">work order</Link>}
                  {e.invoiceNumber && <span className="ml-2 text-xs text-gray-500">{e.invoiceNumber}</span>}
                </td>
                <td className={td}>{e.vendor?.name ?? "—"}</td>
                <td className={td}>{e.recoverable ? <Badge tone="blue">Yes</Badge> : <Badge>No</Badge>}</td>
                <td className={tdr}><M c={e.amountCents} noCents={false} /></td>
                <td className={tdr}><DeleteButton action={deleteExpense.bind(null, e.id)} confirmMessage={`Delete this ${categoryLabel(e.category)} expense?`} /></td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card className="max-w-3xl">
        <h2 className="mb-3 text-lg font-semibold">Record an expense</h2>
        <Form action={createExpense}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SelectField label="Property" name="propertyId" required placeholder="Choose…" defaultValue={f.propertyId} options={properties.map((p) => ({ value: p.id, label: p.name }))} />
            <Field label="Date" name="date" type="date" required defaultValue={todayIso()} />
            <SelectField label="GL category" name="category" required defaultValue="REPAIRS_MAINTENANCE" options={GL_CATEGORIES.map((c) => ({ value: c, label: CATEGORY[c].label }))} />
            <Field label="Amount (USD)" name="amount" required placeholder="1250.00" />
            <Field label="Description" name="description" required />
            <SelectField label="Vendor" name="vendorId" placeholder="None" options={vendors.map((v) => ({ value: v.id, label: v.name }))} />
            <Field label="Invoice #" name="invoiceNumber" />
          </div>
          <CheckboxField label="Recoverable from tenants" name="recoverable" defaultChecked hint="Non-recoverable category expenses are never recovered." />
          <SubmitButton pendingText="Saving…">Record expense</SubmitButton>
        </Form>
      </Card>
    </div>
  );
}
