import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrganization } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { annualOf, budgetVsActual, sumMonths } from "@/lib/accounting/budget";
import { budgetPools, categoryLabel, type GlCategory } from "@/lib/accounting/categories";
import { todayUtcMidnight } from "@/lib/accounting/dates";
import { fmtCents, toCents } from "@/lib/accounting/money";
import { Badge, Card, PageHeader, Stat, btnPrimary } from "@/components/ui";
import { ActionButton, DeleteButton, Field, Form, SubmitButton } from "@/components/form";
import { M, Table, td, tdr, th, thr } from "@/components/accounting/bits";
import { applyBudgetToEstimates, copyBudgetToNextYear, deleteBudget } from "../../actions";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default async function BudgetDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const org = await getOrganization();
  const b = await prisma.budget.findFirst({ where: { id, organizationId: org.id }, include: { property: true, lines: { orderBy: { order: "asc" } } } });
  if (!b) notFound();
  const today = todayUtcMidnight();
  const curY = today.getUTCFullYear();
  const defaultThrough = b.year < curY ? 12 : b.year > curY ? 12 : Math.max(1, today.getUTCMonth());
  const through = Math.min(12, Math.max(1, Number(sp.through) || defaultThrough));
  const lines = b.lines.map((l) => ({ ...l, category: l.category as GlCategory }));
  const expenses = await prisma.expense.findMany({ where: { propertyId: b.propertyId, date: { gte: new Date(Date.UTC(b.year, 0, 1)), lte: new Date(Date.UTC(b.year, 11, 31)) } }, select: { category: true, recoverable: true, amountCents: true, date: true } });
  const ex = expenses.map((e) => ({ category: e.category as GlCategory, recoverable: e.recoverable, amountCents: e.amountCents, month0: e.date.getUTCMonth() }));
  const ytd = budgetVsActual(lines, ex, 0, through - 1);
  const full = budgetVsActual(lines, ex, 0, 11);
  const pools = budgetPools(lines);
  const total = lines.reduce((s, l) => s + annualOf(l), 0);
  const actualByMonth = Array.from({ length: 12 }, (_, m) => ex.filter((e) => e.month0 === m).reduce((s, e) => s + e.amountCents, 0));
  const budgetByMonth = Array.from({ length: 12 }, (_, m) => lines.reduce((s, l) => s + l.monthlyCents[m], 0));
  const next = await prisma.budget.findUnique({ where: { propertyId_year: { propertyId: b.propertyId, year: b.year + 1 } }, select: { id: true } });
  const prev = await prisma.budget.findUnique({ where: { propertyId_year: { propertyId: b.propertyId, year: b.year - 1 } }, select: { id: true } });
  const fullAnnualByKey = new Map(full.rows.map((r) => [r.key, r.budgetCents]));
  const pc = (v: unknown) => toCents(v == null ? 0 : String(v));
  const matchesProperty =
    pc(b.property.budgetCam) === pools.cam && pc(b.property.budgetRepairs) === pools.repairs && pc(b.property.budgetTaxes) === pools.taxes && pc(b.property.budgetInsurance) === pools.insurance;

  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/accounting/budgets" className="text-blue-700 hover:underline">← Budgets</Link></p>
      <PageHeader
        title={`${b.property.name} · ${b.year} budget`}
        sub={<>{b.notes ?? "Operating budget"} {matchesProperty && <Badge tone="green">Drives tenant estimates</Badge>}</>}
        actions={
          <>
            {prev && <Link href={`/accounting/budgets/${prev.id}`} className="text-sm text-blue-700 hover:underline">← {b.year - 1}</Link>}
            {next && <Link href={`/accounting/budgets/${next.id}`} className="text-sm text-blue-700 hover:underline">{b.year + 1} →</Link>}
            <Link href={`/accounting/budgets/${b.id}/edit`} className={btnPrimary}>Edit budget</Link>
            <DeleteButton action={deleteBudget.bind(null, b.id)} confirmMessage={`Delete the ${b.year} budget for ${b.property.name}?`} label="Delete" />
          </>
        }
      />
      {sp.applied && <div role="status" className="mb-4 rounded-md border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800">Property budgets updated: lease pages now bill CAM, repairs, tax and insurance estimates from this budget.</div>}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-5">
        <Stat label="Total budget" value={fmtCents(total, { noCents: true })} sub={`${lines.length} lines`} />
        <Stat label="Recoverable" value={fmtCents(pools.cam + pools.repairs + pools.taxes + pools.insurance, { noCents: true })} sub={`CAM ${fmtCents(pools.cam, { noCents: true })} · R&M ${fmtCents(pools.repairs, { noCents: true })}`} />
        <Stat label={`Budget Jan–${MONTHS[through - 1]}`} value={fmtCents(ytd.totals.budgetCents, { noCents: true })} />
        <Stat label={`Actual Jan–${MONTHS[through - 1]}`} value={<span data-testid="bva-actual">{fmtCents(ytd.totals.actualCents, { noCents: true })}</span>} />
        <Stat label="Variance" value={<M c={ytd.totals.varianceCents} tone="variance" />} sub={ytd.totals.varianceCents >= 0 ? "Under budget" : "Over budget"} />
      </div>

      <Card className="mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Budget vs actual</h2>
          <form method="get" className="flex items-center gap-2 text-sm print:hidden">
            <label htmlFor="through" className="text-gray-600">Through</label>
            <select id="through" name="through" defaultValue={String(through)} className="rounded-md border border-gray-300 px-2 py-1">
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m} {b.year}</option>)}
            </select>
            <button className="rounded-md border border-gray-300 bg-white px-2 py-1">Apply</button>
          </form>
        </div>
        <Table testId="bva-table">
          <thead>
            <tr><th className={th}>Category</th><th className={th}>Type</th><th className={thr}>Annual budget</th><th className={thr}>Budget to date</th><th className={thr}>Actual to date</th><th className={thr}>Variance</th><th className={thr}>%</th></tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {ytd.rows.map((r) => (
              <tr key={r.key} data-testid="bva-row">
                <td className={td}>{r.label}</td>
                <td className={td}>{r.recoverable ? <Badge tone="blue">Recoverable</Badge> : <Badge>Non-recoverable</Badge>}{r.category === "ADMIN_FEE" && <span className="ml-1 text-xs text-gray-500">computed in CAM recon</span>}</td>
                <td className={tdr}><M c={fullAnnualByKey.get(r.key) ?? 0} /></td>
                <td className={tdr}><M c={r.budgetCents} /></td>
                <td className={tdr}><M c={r.actualCents} /></td>
                <td className={tdr}><M c={r.varianceCents} tone="variance" /></td>
                <td className={tdr}>{r.variancePct == null ? "—" : `${(r.variancePct * 100).toFixed(1)}%`}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-gray-200 font-semibold">
            <tr><td className={td} colSpan={2}>Total</td><td className={tdr}><M c={full.totals.budgetCents} /></td><td className={tdr}><M c={ytd.totals.budgetCents} /></td><td className={tdr}><M c={ytd.totals.actualCents} /></td><td className={tdr}><M c={ytd.totals.varianceCents} tone="variance" /></td><td className={tdr}>{ytd.totals.budgetCents ? `${((ytd.totals.varianceCents / ytd.totals.budgetCents) * 100).toFixed(1)}%` : "—"}</td></tr>
          </tfoot>
        </Table>
        <p className="mt-2 text-xs text-gray-500">Variance = budget − actual. Green is under budget, red over. <Link href={`/accounting/expenses?propertyId=${b.propertyId}&from=${b.year}-01-01&to=${b.year}-12-31`} className="text-blue-700 hover:underline">See the expenses</Link>.</p>
      </Card>

      <Card className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">Monthly budget</h2>
        <Table className="text-xs" testId="budget-monthly">
          <thead><tr><th className={th}>Line</th>{MONTHS.map((m) => <th key={m} className={thr}>{m}</th>)}<th className={thr}>Annual</th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {lines.map((l) => (
              <tr key={l.id}>
                <td className={td}>{categoryLabel(l.category)}{l.description ? <span className="block text-gray-500">{l.description}</span> : null}{!l.recoverable && <span className="block text-gray-500">non-recoverable</span>}</td>
                {l.monthlyCents.map((c, i) => <td key={i} className={tdr}><M c={c} /></td>)}
                <td className={tdr}><M c={annualOf(l)} strong /></td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-gray-200">
            <tr className="font-semibold"><td className={td}>Total budget</td>{budgetByMonth.map((c, i) => <td key={i} className={tdr}><M c={c} /></td>)}<td className={tdr}><M c={total} /></td></tr>
            <tr><td className={td}>Actual</td>{actualByMonth.map((c, i) => <td key={i} className={tdr}>{c ? <M c={c} /> : <span className="text-gray-300">—</span>}</td>)}<td className={tdr}><M c={sumMonths(actualByMonth, 0, 11)} /></td></tr>
            <tr><td className={td}>Variance</td>{actualByMonth.map((c, i) => <td key={i} className={tdr}>{c ? <M c={budgetByMonth[i] - c} tone="variance" /> : ""}</td>)}<td className={tdr} /></tr>
          </tfoot>
        </Table>
      </Card>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2 print:hidden">
        <Card>
          <h2 className="mb-1 text-lg font-semibold">Copy to {b.year + 1}</h2>
          {next ? (
            <p className="text-sm text-gray-600">A {b.year + 1} budget already exists. <Link href={`/accounting/budgets/${next.id}`} className="text-blue-700 hover:underline">Open it</Link>.</p>
          ) : (
            <Form action={copyBudgetToNextYear.bind(null, b.id)}>
              <p className="text-sm text-gray-600">Creates the {b.year + 1} budget from this one, every month grown by the increase.</p>
              <div className="max-w-xs"><Field label="Increase (%)" name="increasePct" type="number" step="0.1" defaultValue={3} /></div>
              <SubmitButton pendingText="Copying…">Copy to {b.year + 1}</SubmitButton>
            </Form>
          )}
        </Card>
        <Card>
          <h2 className="mb-1 text-lg font-semibold">Tenant estimates</h2>
          <p className="mb-3 text-sm text-gray-600">
            Monthly charges post from each year&apos;s budget automatically. The lease pages show estimates from the property&apos;s annual budget fields; copy this budget&apos;s recoverable pools there (CAM {fmtCents(pools.cam, { noCents: true })}, R&amp;M {fmtCents(pools.repairs, { noCents: true })}, taxes {fmtCents(pools.taxes, { noCents: true })}, insurance {fmtCents(pools.insurance, { noCents: true })}).
          </p>
          <ActionButton action={applyBudgetToEstimates.bind(null, b.id)} label={matchesProperty ? "Already in use for estimates" : "Use for lease estimates"} tone={matchesProperty ? "neutral" : "primary"} confirmMessage="Update the property's annual budgets (lease estimates) from this budget?" />
        </Card>
      </div>
    </div>
  );
}
