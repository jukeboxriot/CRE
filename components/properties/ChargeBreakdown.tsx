import { CHARGE_KEYS, type LeaseCharges, type PropertyCtx } from "@/lib/charges";
import { money } from "@/lib/format";
import type { RecoveryReport } from "@/lib/portfolio";
import { Badge, Card } from "@/components/ui";
import { cn } from "@/lib/utils";

const methodLabel = { PRO_RATA: "Pro rata", FIXED: "Fixed", NOT_CHARGED: "Not charged" } as const;
const shareSource = { override: "manual override", sqft: "unit sq ft ÷ GLA", none: "no sq ft / GLA" } as const;

/** Full per-charge breakdown for one lease (monthly). */
export function ChargeBreakdown({ charges, ctx, unitSqFt }: { charges: LeaseCharges; ctx: PropertyCtx; unitSqFt: number }) {
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">
        Pro rata share <strong>{(charges.share.ratio * 100).toFixed(2)}%</strong>
        {" "}({shareSource[charges.share.source]}
        {charges.share.source === "sqft" && <>: {unitSqFt.toLocaleString("en-US")} ÷ {ctx.gla.toLocaleString("en-US")} sq ft GLA{ctx.glaSource === "override" ? " (override)" : ""}</>}).
      </p>
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase text-gray-500">
          <tr>
            <th className="pb-2">Charge</th>
            <th className="pb-2">Method</th>
            <th className="pb-2">Basis</th>
            <th className="pb-2 text-right">Before cap</th>
            <th className="pb-2 text-right">Cap</th>
            <th className="pb-2 text-right">Billed / mo</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          <tr>
            <td className="py-2 font-medium">Base rent</td>
            <td className="py-2 text-gray-500">Set per lease</td>
            <td className="py-2 text-gray-500">—</td>
            <td className="py-2 text-right text-gray-500">—</td>
            <td className="py-2 text-right text-gray-500">—</td>
            <td className="py-2 text-right">{money(charges.base)}</td>
          </tr>
          {CHARGE_KEYS.map((k) => {
            const l = charges.lines[k];
            return (
              <tr key={k}>
                <td className="py-2 font-medium">{l.label}</td>
                <td className="py-2">{methodLabel[l.method]}</td>
                <td className="py-2 text-gray-600">
                  {l.method === "PRO_RATA" && <>{money(l.annualBudget)}/yr × {(charges.share.ratio * 100).toFixed(2)}% ÷ 12</>}
                  {l.method === "FIXED" && "Fixed amount per lease"}
                  {l.method === "NOT_CHARGED" && "—"}
                </td>
                <td className="py-2 text-right">{l.method === "PRO_RATA" ? money(l.uncappedMonthly) : "—"}</td>
                <td className="py-2 text-right">
                  {l.capAnnual != null ? (
                    <span className="inline-flex items-center gap-2">
                      {money(l.capAnnual)}/yr
                      {l.capped ? <Badge tone="amber">Cap applied</Badge> : <Badge>Not reached</Badge>}
                    </span>
                  ) : (
                    <span className="text-gray-400">—</span>
                  )}
                </td>
                <td className={cn("py-2 text-right", l.capped && "text-amber-700")}>{money(l.monthly)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t-2 border-gray-200 font-semibold">
          <tr>
            <td className="pt-2" colSpan={5}>Gross occupancy cost / month</td>
            <td className="pt-2 text-right">{money(charges.grossMonthly)}</td>
          </tr>
          <tr className="text-xs font-normal text-gray-500">
            <td colSpan={5} className="pt-1">
              Recoveries {money(charges.recoveriesMonthly)}/mo
              {charges.capLossMonthly > 0 && <> · landlord absorbs {money(charges.capLossMonthly)}/mo due to caps</>}
            </td>
            <td className="pt-1 text-right">{money(charges.grossMonthly * 12)}/yr</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Property-level: budgeted expenses vs what tenants are billed, with the unrecovered gap explained. */
export function RecoveryPanel({ r, editHref }: { r: RecoveryReport; editHref: string }) {
  if (r.expensesAnnual === 0) {
    return (
      <Card>
        <h2 className="mb-1 text-lg font-semibold">Operating expenses &amp; recoveries</h2>
        <p className="text-sm text-gray-600">
          No operating expense budget yet. <a href={editHref} className="text-blue-700 hover:underline">Add annual budgets</a> (CAM, insurance, taxes, repairs) to compute tenant charges.
        </p>
      </Card>
    );
  }
  const pctRec = r.recoveredAnnual / r.expensesAnnual;
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Operating expenses &amp; recoveries (annual)</h2>
        <span className="text-sm text-gray-500">
          GLA {r.ctx.gla.toLocaleString("en-US")} sq ft ({r.ctx.glaSource === "override" ? "override" : "sum of unit sq ft"})
        </span>
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase text-gray-500">
          <tr>
            <th className="pb-2">Category</th>
            <th className="pb-2 text-right">Budgeted expense</th>
            <th className="pb-2 text-right">Billed to tenants</th>
            <th className="pb-2 text-right">Unrecovered</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {r.byCategory.map((c) => (
            <tr key={c.key}>
              <td className="py-2">{c.label}</td>
              <td className="py-2 text-right">{money(c.budget)}</td>
              <td className="py-2 text-right">{money(c.recovered)}</td>
              <td className="py-2 text-right">{money(c.budget - c.recovered)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-gray-200 font-semibold">
          <tr>
            <td className="pt-2">Total</td>
            <td className="pt-2 text-right">{money(r.expensesAnnual)}</td>
            <td className="pt-2 text-right">{money(r.recoveredAnnual)} <span className="font-normal text-gray-500">({Math.round(pctRec * 100)}%)</span></td>
            <td className="pt-2 text-right text-red-700">{money(r.unrecoveredAnnual)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="mt-3 text-sm text-gray-600" data-testid="unrecovered-line">
        Landlord&apos;s unrecovered amount <strong>{money(r.unrecoveredAnnual)}/yr</strong> = vacancy{" "}
        <strong>{money(r.vacancyLossAnnual)}</strong> + caps <strong>{money(r.capLossAnnual)}</strong> + other{" "}
        <strong>{money(r.otherAnnual)}</strong>
        <span className="text-gray-400"> (other: fixed amounts, not-charged items, share overrides)</span>
      </p>
    </Card>
  );
}
