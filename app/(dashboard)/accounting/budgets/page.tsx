import Link from "next/link";
import { getOrganization } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { budgetPools } from "@/lib/accounting/categories";
import { annualOf } from "@/lib/accounting/budget";
import { todayUtcMidnight } from "@/lib/accounting/dates";
import type { GlCategory } from "@/lib/accounting/categories";
import { Card, PageHeader } from "@/components/ui";
import { Field, Form, SelectField, SubmitButton } from "@/components/form";
import { FilterBar, M, Table, td, tdr, th, thr } from "@/components/accounting/bits";
import { createBudget } from "../actions";

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const org = await getOrganization();
  const properties = await prisma.property.findMany({ where: { organizationId: org.id }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const year = sp.year ? Number(sp.year) : undefined;
  const budgets = await prisma.budget.findMany({
    where: { organizationId: org.id, ...(sp.propertyId ? { propertyId: sp.propertyId } : {}), ...(year ? { year } : {}) },
    include: { property: { select: { name: true } }, lines: true },
    orderBy: [{ year: "desc" }, { property: { name: "asc" } }],
  });
  const ids = budgets.map((b) => b.id);
  // Actuals per budget (same property + year).
  const actuals = new Map<string, number>();
  for (const b of budgets) {
    const a = await prisma.expense.aggregate({ where: { propertyId: b.propertyId, date: { gte: new Date(Date.UTC(b.year, 0, 1)), lte: new Date(Date.UTC(b.year, 11, 31)) } }, _sum: { amountCents: true } });
    actuals.set(b.id, a._sum.amountCents ?? 0);
  }
  const years = [...new Set((await prisma.budget.findMany({ where: { organizationId: org.id }, select: { year: true } })).map((b) => b.year))].sort((a, b) => b - a);
  const thisYear = todayUtcMidnight().getUTCFullYear();

  return (
    <div>
      <PageHeader title="Budgets" sub="Annual operating budgets per property. Recoverable lines drive tenant CAM, tax and insurance estimates." />
      <FilterBar properties={properties} values={{ propertyId: sp.propertyId, year: sp.year }} fields={["property", "year"]} years={years} />
      <Card className="mb-6">
        <Table testId="budgets-table">
          <thead>
            <tr>
              <th className={th}>Property</th><th className={th}>Year</th><th className={thr}>Lines</th><th className={thr}>CAM</th><th className={thr}>R&amp;M</th><th className={thr}>Taxes</th><th className={thr}>Insurance</th><th className={thr}>Non-recoverable</th><th className={thr}>Total budget</th><th className={thr}>Actual</th><th className={thr}>Variance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {budgets.length === 0 && <tr><td colSpan={11} className="px-3 py-6 text-center text-gray-500">No budgets match.</td></tr>}
            {budgets.map((b) => {
              const lines = b.lines as { category: GlCategory; recoverable: boolean; monthlyCents: number[] }[];
              const pools = budgetPools(lines);
              const total = lines.reduce((s, l) => s + annualOf(l), 0);
              const nonRec = total - pools.cam - pools.repairs - pools.taxes - pools.insurance;
              const act = actuals.get(b.id) ?? 0;
              return (
                <tr key={b.id} data-testid="budget-row">
                  <td className={td}><Link href={`/accounting/budgets/${b.id}`} className="font-medium text-blue-700 hover:underline">{b.property.name}</Link></td>
                  <td className={td}>{b.year}</td>
                  <td className={tdr}>{b.lines.length}</td>
                  <td className={tdr}><M c={pools.cam} /></td>
                  <td className={tdr}><M c={pools.repairs} /></td>
                  <td className={tdr}><M c={pools.taxes} /></td>
                  <td className={tdr}><M c={pools.insurance} /></td>
                  <td className={tdr}><M c={nonRec} /></td>
                  <td className={tdr}><M c={total} strong /></td>
                  <td className={tdr}><M c={act} /></td>
                  <td className={tdr}>{act ? <M c={total - act} tone="variance" /> : <span className="text-gray-400">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        {ids.length > 0 && <p className="mt-3 text-xs text-gray-500">Variance = full-year budget − actual recorded so far (green = under budget). Open a budget for month-by-month budget vs actual.</p>}
      </Card>

      <Card className="max-w-3xl">
        <h2 className="mb-3 text-lg font-semibold">New budget</h2>
        <Form action={createBudget}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SelectField label="Property" name="propertyId" required placeholder="Choose…" options={properties.map((p) => ({ value: p.id, label: p.name }))} />
            <Field label="Year" name="year" type="number" required defaultValue={thisYear + 1} />
            <SelectField
              label="Start from"
              name="copy"
              defaultValue="prior"
              options={[
                { value: "prior", label: "Copy last year's budget" },
                { value: "property", label: "Property's current annual budgets (spread evenly)" },
                { value: "blank", label: "Blank (every GL category at $0)" },
              ]}
            />
            <Field label="Increase when copying (%)" name="increasePct" type="number" step="0.1" defaultValue={3} hint="Applied to every month of every line" />
          </div>
          <SubmitButton pendingText="Creating…">Create budget</SubmitButton>
        </Form>
      </Card>
    </div>
  );
}
