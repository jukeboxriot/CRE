import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrganization } from "@/lib/org";
import { loadRecon } from "@/lib/accounting/recon-view";
import { CATEGORY } from "@/lib/accounting/categories";
import { grossUp, POOL_LABELS } from "@/lib/accounting/cam";
import { addMonthsUtc, isoDay, todayUtcMidnight } from "@/lib/accounting/dates";
import { fmtCents, pctRatio } from "@/lib/accounting/money";
import { fmtDate } from "@/lib/format";
import { Badge, Card, PageHeader, Stat } from "@/components/ui";
import { ActionButton, CheckboxField, DeleteButton, Field, Form, SubmitButton } from "@/components/form";
import { M, ReconBadge, Table, td, tdr, th, thr } from "@/components/accounting/bits";
import { billRecon, deleteRecon, finalizeRecon, reopenRecon } from "../../actions";

export default async function ReconDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const org = await getOrganization();
  const data = await loadRecon(id, org.id);
  if (!data) notFound();
  const { recon, view } = data;
  const occ = pctRatio(view.occupancyPct.toFixed(6));
  const target = pctRatio(95);
  const due = isoDay(addMonthsUtc(todayUtcMidnight(), 1));
  const owing = view.leases.filter((l) => l.balanceCents > 0);
  const credits = view.leases.filter((l) => l.balanceCents < 0);

  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/accounting/cam-reconciliation" className="text-blue-700 hover:underline">← CAM Reconciliation</Link></p>
      <PageHeader
        title={`${recon.property.name} · ${recon.year} reconciliation`}
        sub={
          <span data-testid="recon-status">
            <ReconBadge status={recon.status} /> {recon.finalizedAt && <span className="text-sm">Finalized {fmtDate(recon.finalizedAt)}</span>} {recon.billedAt && <span className="text-sm">· Billed {fmtDate(recon.billedAt)} ({recon.charges.length} true-up charges)</span>}
            {view.live && <span className="ml-2 text-sm text-gray-500">Live numbers: they update as expenses, terms and billed estimates change until you finalize.</span>}
          </span>
        }
        actions={
          recon.status === "DRAFT" ? (
            <DeleteButton action={deleteRecon.bind(null, recon.id)} confirmMessage="Delete this draft reconciliation?" label="Delete draft" />
          ) : recon.status === "FINALIZED" ? (
            <ActionButton action={reopenRecon.bind(null, recon.id)} label="Reopen as draft" confirmMessage="Reopen? The frozen results are discarded and recomputed live." />
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-5">
        <Stat label="Recoverable expenses" value={fmtCents(view.totalRecoverableCents, { noCents: true })} sub={`${view.pools.length} categories, actual ${recon.year}`} />
        <Stat label="Average occupancy" value={`${view.occupancyPct.toFixed(1)}%`} sub={`GLA ${view.gla.toLocaleString()} sq ft · drives gross-up`} />
        <Stat label="Billed to tenants" value={<span data-testid="recon-recoverable">{fmtCents(view.totals.recoverableCents, { noCents: true })}</span>} sub={`Estimates paid ${fmtCents(view.totals.estimatesCents, { noCents: true })}`} />
        <Stat label="Net true-up" value={<span data-testid="recon-net"><M c={view.totals.balanceCents} /></span>} sub={`${owing.length} owe · ${credits.length} credit`} />
        <Stat label="Landlord absorbs" value={fmtCents(view.landlordAbsorbedCents, { noCents: true })} sub="Vacancy, caps, exclusions, fixed/non-charged pools" />
      </div>

      <Card className="mt-6" data-testid="recon-tenants">
        <h2 className="mb-3 text-lg font-semibold">Tenant results</h2>
        <Table className="text-xs">
          <thead>
            <tr>
              <th className={th}>Tenant</th><th className={thr}>Sq ft</th><th className={thr}>Share</th><th className={thr}>Occupied</th>
              <th className={thr}>CAM</th><th className={thr}>R&amp;M</th><th className={thr}>Taxes</th><th className={thr}>Insurance</th>
              <th className={thr}>Caps</th><th className={thr}>Admin fee</th><th className={thr}>Base yr / stop</th><th className={thr}>Total owed</th><th className={thr}>Estimates billed</th><th className={thr}>Due / (credit)</th><th className={th} />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {view.leases.map((l) => (
              <tr key={l.leaseId} data-testid="recon-tenant" data-tenant={l.tenantName}>
                <td className={td}>
                  <Link href={`/properties/${l.propertyId}/units/${l.unitId}/leases/${l.leaseId}`} className="font-medium text-blue-700 hover:underline">{l.tenantName}</Link>
                  <span className="block text-gray-500">Suite {l.unitNumber}{l.fixedPools.length ? ` · fixed ${l.fixedPools.map((p) => POOL_LABELS[p]).join(", ")}` : ""}{l.grossUpApplied ? " · grossed up" : ""}</span>
                </td>
                <td className={tdr}>{l.sqFt?.toLocaleString() ?? "—"}</td>
                <td className={tdr}>{l.share.pct.toFixed(2)}%</td>
                <td className={tdr}>{Math.round(l.occupancyFactor * 1000) / 10}%</td>
                {(["cam", "repairs", "taxes", "insurance"] as const).map((p) => (
                  <td key={p} className={tdr}>{l.reconciledPools.includes(p) ? <M c={l.poolCents[p]} /> : <span className="text-gray-400">{l.fixedPools.includes(p) ? "fixed" : "n/a"}</span>}</td>
                ))}
                <td className={tdr}>{l.cap.reductionCents + (l.repairCap?.reductionCents ?? 0) ? <M c={-(l.cap.reductionCents + (l.repairCap?.reductionCents ?? 0))} /> : "—"}</td>
                <td className={tdr}>{l.adminFee.cents ? <M c={l.adminFee.cents} /> : "—"}</td>
                <td className={tdr}>{l.stop.deductionCents ? <M c={-l.stop.deductionCents} /> : "—"}</td>
                <td className={tdr}><M c={l.recoverableCents} strong /></td>
                <td className={tdr}><M c={l.estimatesCents} /></td>
                <td className={tdr} data-testid="recon-balance"><M c={l.balanceCents} strong noCents={false} /></td>
                <td className={tdr}><Link href={`/accounting/cam-reconciliation/${recon.id}/statement/${l.leaseId}`} className="text-blue-700 hover:underline" data-testid="statement-link">Statement</Link></td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-gray-300 font-semibold">
            <tr><td className={td} colSpan={11}>Total</td><td className={tdr}><M c={view.totals.recoverableCents} /></td><td className={tdr}><M c={view.totals.estimatesCents} /></td><td className={tdr}><M c={view.totals.balanceCents} noCents={false} /></td><td /></tr>
          </tfoot>
        </Table>
        <p className="mt-3 text-xs text-gray-500">
          Share = suite sq ft ÷ GLA (or the lease&apos;s override). Occupied = days the lease ran in {recon.year}. Only pro rata charges reconcile; fixed CAM stays as agreed. Caps limit controllable expenses; the admin fee is computed on capped CAM + R&amp;M. Edit a tenant&apos;s recovery terms on its lease page.
        </p>
      </Card>

      <Card className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">Recoverable expense pool</h2>
        <Table testId="recon-pool">
          <thead><tr><th className={th}>Category</th><th className={th}>Pool</th><th className={th}>Flags</th><th className={thr}>Actual {recon.year}</th><th className={thr}>Grossed up to 95%</th></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {view.pools.map((p) => (
              <tr key={p.category}>
                <td className={td}>{p.label}</td>
                <td className={td}>{POOL_LABELS[p.pool]}</td>
                <td className={td}>{p.controllable ? <Badge tone="blue">Controllable</Badge> : <Badge>Uncontrollable</Badge>} {p.variable && <Badge tone="amber">Variable</Badge>}</td>
                <td className={tdr}><M c={p.actualCents} noCents={false} /></td>
                <td className={tdr}><M c={grossUp(p.actualCents, CATEGORY[p.category].variable, occ, target)} noCents={false} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-gray-300 font-semibold"><tr><td className={td} colSpan={3}>Total</td><td className={tdr}><M c={view.totalRecoverableCents} noCents={false} /></td><td /></tr></tfoot>
        </Table>
        <p className="mt-2 text-xs text-gray-500">Non-recoverable expenses and admin fee invoices are excluded. Variable expenses are grossed up only for leases that allow it, and only when occupancy is below their gross-up level.</p>
      </Card>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2 print:hidden">
        {recon.status === "DRAFT" && (
          <Card data-testid="finalize-card">
            <h2 className="mb-1 text-lg font-semibold">Finalize</h2>
            <p className="mb-3 text-sm text-gray-600">Freezes these results and the tenant statements. You can bill the true-ups now or later.</p>
            <Form action={finalizeRecon.bind(null, recon.id)}>
              <CheckboxField label="Also create the true-up charges on each lease now" name="billNow" />
              <div className="max-w-xs"><Field label="True-up due date" name="dueDate" type="date" defaultValue={due} hint="Used when billing now" /></div>
              <SubmitButton pendingText="Finalizing…">Finalize reconciliation</SubmitButton>
            </Form>
          </Card>
        )}
        {recon.status === "FINALIZED" && (
          <Card data-testid="bill-card">
            <h2 className="mb-1 text-lg font-semibold">Bill true-ups</h2>
            <p className="mb-3 text-sm text-gray-600">Creates a CAM true-up charge on each lease: {owing.length} balance{owing.length === 1 ? "" : "s"} due ({fmtCents(owing.reduce((s, l) => s + l.balanceCents, 0))}) and {credits.length} credit{credits.length === 1 ? "" : "s"} ({fmtCents(credits.reduce((s, l) => s + l.balanceCents, 0), { parens: true })}).</p>
            <Form action={billRecon.bind(null, recon.id)}>
              <div className="max-w-xs"><Field label="Due date" name="dueDate" type="date" required defaultValue={due} /></div>
              <SubmitButton pendingText="Billing…">Bill true-ups</SubmitButton>
            </Form>
          </Card>
        )}
        {recon.status === "BILLED" && (
          <Card data-testid="billed-card">
            <h2 className="mb-1 text-lg font-semibold">Billed</h2>
            <ul className="space-y-1 text-sm">
              {recon.charges.map((c) => {
                const l = view.leases.find((x) => x.leaseId === c.leaseId);
                return <li key={c.id} className="flex justify-between"><Link href={`/accounting/receivables?leaseId=${c.leaseId}`} className="text-blue-700 hover:underline">{l?.tenantName ?? "Tenant"}</Link><span>due {fmtDate(c.dueDate)} · <M c={c.amountCents} noCents={false} /></span></li>;
              })}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
