import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrganization } from "@/lib/org";
import { loadRecon } from "@/lib/accounting/recon-view";
import { POOLS, POOL_LABELS } from "@/lib/accounting/cam";
import { fmtCents } from "@/lib/accounting/money";
import { todayUtcMidnight } from "@/lib/accounting/dates";
import { fmtDate } from "@/lib/format";
import { PrintButton } from "@/components/accounting/PrintButton";

const money = (c: number) => fmtCents(c, { parens: true });

export default async function Statement({ params }: { params: Promise<{ id: string; leaseId: string }> }) {
  const { id, leaseId } = await params;
  const org = await getOrganization();
  const data = await loadRecon(id, org.id);
  if (!data) notFound();
  const { recon, view } = data;
  const l = view.leases.find((x) => x.leaseId === leaseId);
  if (!l) notFound();
  const p = recon.property;
  const charge = recon.charges.find((c) => c.leaseId === leaseId);
  const stmtDate = recon.finalizedAt ?? todayUtcMidnight();
  const cell = "px-2 py-1.5";
  const r = "px-2 py-1.5 text-right tabular-nums";
  const repairsCapped = l.repairCap?.reductionCents ?? 0;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link href={`/accounting/cam-reconciliation/${recon.id}`} className="text-sm text-blue-700 hover:underline">← {p.name} · {recon.year} reconciliation</Link>
        <PrintButton />
      </div>
      <article className="relative rounded-lg bg-white p-10 shadow print:p-0 print:shadow-none" data-testid="statement">
        {recon.status === "DRAFT" && <div className="pointer-events-none absolute right-10 top-10 rotate-12 rounded border-4 border-amber-400 px-4 py-1 text-2xl font-black uppercase tracking-widest text-amber-400" data-testid="draft-mark">Draft</div>}
        <header className="mb-8 border-b border-gray-200 pb-6">
          <div className="text-sm font-semibold uppercase tracking-wide text-gray-500">{recon.organization.name}</div>
          <h1 className="mt-1 text-2xl font-bold">{recon.year} Operating Expense Reconciliation</h1>
          <div className="mt-4 grid grid-cols-2 gap-6 text-sm">
            <div>
              <div className="font-semibold">{l.tenantName}</div>
              <div>Suite {l.unitNumber}, {p.name}</div>
              <div>{p.address}, {p.city}, {p.state} {p.zip}</div>
            </div>
            <div className="text-right">
              <div>Statement date: {fmtDate(stmtDate)}</div>
              <div>Period: Jan 1 – Dec 31, {recon.year}</div>
              {l.occupancyFactor < 1 && <div>Your occupancy: {(l.occupancyFactor * 100).toFixed(1)}% of the year</div>}
            </div>
          </div>
        </header>

        <section className="mb-6 text-sm">
          <p>
            Your pro rata share is <strong>{l.share.pct.toFixed(4)}%</strong>
            {l.share.source === "sqft" ? ` (${l.sqFt?.toLocaleString()} sq ft ÷ ${view.gla.toLocaleString()} sq ft GLA)` : l.share.source === "override" ? " (per your lease)" : ""}.
            {l.grossUpApplied && <> Variable expenses are grossed up to your lease&apos;s occupancy level because the center averaged {view.occupancyPct.toFixed(1)}% occupied.</>}
          </p>
        </section>

        <table className="mb-6 w-full text-sm" data-testid="statement-lines">
          <thead className="border-b border-gray-300 text-xs uppercase text-gray-500">
            <tr><th className={`${cell} text-left`}>Expense</th><th className={`${cell} text-right`}>Center total</th><th className={`${cell} text-right`}>Your share</th></tr>
          </thead>
          {POOLS.filter((pool) => l.lines.some((x) => x.pool === pool)).map((pool) => {
            const lines = l.lines.filter((x) => x.pool === pool);
            const reconciled = l.reconciledPools.includes(pool);
            return (
              <tbody key={pool} className="border-b border-gray-100">
                <tr><td colSpan={3} className="px-2 pt-3 text-xs font-bold uppercase text-gray-600">{POOL_LABELS[pool]}{!reconciled && <span className="ml-2 font-normal normal-case text-gray-500">{l.fixedPools.includes(pool) ? "— fixed under your lease, not reconciled" : "— not charged under your lease"}</span>}</td></tr>
                {lines.map((x) => (
                  <tr key={x.category} className={x.status !== "included" ? "text-gray-400" : undefined}>
                    <td className={cell}>{x.label}{x.status === "excluded" && " (excluded by your lease)"}{x.grossedCents !== x.actualCents && <span className="block text-xs text-gray-500">actual {money(x.actualCents)}, grossed up</span>}</td>
                    <td className={r}>{money(x.grossedCents)}</td>
                    <td className={r}>{x.status === "included" ? money(x.tenantCents) : "—"}</td>
                  </tr>
                ))}
                {reconciled && <tr className="font-medium"><td className={cell}>Subtotal</td><td /><td className={r}>{money(l.poolCents[pool])}</td></tr>}
              </tbody>
            );
          })}
          <tbody className="border-t-2 border-gray-300">
            {repairsCapped > 0 && <tr><td className={cell}>Repairs cap ({money(l.repairCap!.limitCents)} for the period)</td><td /><td className={r}>{money(-repairsCapped)}</td></tr>}
            {l.cap.reductionCents > 0 && <tr><td className={cell}>Controllable expense cap: {l.cap.note} (limit {money(l.cap.limitCents ?? 0)})</td><td /><td className={r}>{money(-l.cap.reductionCents)}</td></tr>}
            {l.adminFee.cents > 0 && <tr><td className={cell}>Administrative fee ({l.adminFee.pct}% of {money(l.adminFee.baseCents)})</td><td /><td className={r}>{money(l.adminFee.cents)}</td></tr>}
            {l.stop.deductionCents > 0 && <tr><td className={cell}>Less: {l.stop.note}</td><td /><td className={r}>{money(-l.stop.deductionCents)}</td></tr>}
            <tr className="font-semibold"><td className={cell}>Your {recon.year} expense obligation</td><td /><td className={r} data-testid="stmt-owed">{money(l.recoverableCents)}</td></tr>
            {POOLS.filter((pool) => l.reconciledPools.includes(pool)).map((pool) => (
              <tr key={pool} className="text-gray-700"><td className={cell}>Less: {POOL_LABELS[pool]} estimates billed</td><td /><td className={r}>{money(-l.estimatesByPool[pool])}</td></tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-gray-900 text-base font-bold">
              <td className={cell}>{l.balanceCents >= 0 ? "Balance due" : "Credit to you"}</td>
              <td />
              <td className={r} data-testid="stmt-balance">{fmtCents(Math.abs(l.balanceCents))}</td>
            </tr>
          </tfoot>
        </table>

        <footer className="text-xs text-gray-500">
          {l.balanceCents > 0 ? (
            <p>{charge ? `This balance was billed to your account, due ${fmtDate(charge.dueDate)}.` : "This balance will be billed to your account with a due date at least 30 days out."}</p>
          ) : l.balanceCents < 0 ? (
            <p>{charge ? `This credit was applied to your account on ${fmtDate(charge.dueDate)}.` : "This credit will be applied to your account."}</p>
          ) : (
            <p>No adjustment is due.</p>
          )}
          <p className="mt-2">Supporting invoices are available on request for 60 days from the statement date, as provided in your lease.</p>
        </footer>
      </article>
    </div>
  );
}
