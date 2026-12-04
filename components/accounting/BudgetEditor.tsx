"use client";

import { useMemo, useState } from "react";
import { Form, SubmitButton, TextAreaField, type FormAction } from "@/components/form";
import { CATEGORY, GL_CATEGORIES, type GlCategory } from "@/lib/accounting/categories";
import { fmtCents, splitEvenly, toCents } from "@/lib/accounting/money";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type EditorLine = { key: string; category: GlCategory; description: string; recoverable: boolean; monthly: string[] };

const safeCents = (s: string) => {
  const t = s.replace(/[$,\s]/g, "");
  if (t === "") return 0;
  return /^-?\d+(\.\d{1,2})?$/.test(t) ? toCents(t) : NaN;
};
const toStr = (c: number) => (c / 100).toFixed(2).replace(/\.00$/, "");
let seq = 0;

export function BudgetEditor({ action, initial, notes, cancelHref }: { action: FormAction; initial: Omit<EditorLine, "key">[]; notes: string | null; cancelHref: string }) {
  const [lines, setLines] = useState<EditorLine[]>(() => initial.map((l) => ({ ...l, key: `l${seq++}` })));
  const update = (key: string, patch: Partial<EditorLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const totals = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, m) => lines.reduce((s, l) => s + (safeCents(l.monthly[m]) || 0), 0));
    return { months, annual: months.reduce((s, x) => s + x, 0), bad: lines.some((l) => l.monthly.some((v) => Number.isNaN(safeCents(v)))) };
  }, [lines]);
  const payload = JSON.stringify(lines.map((l) => ({ category: l.category, description: l.description, recoverable: l.recoverable, monthly: l.monthly })));
  const input = "w-full rounded border border-gray-300 px-1.5 py-1 text-right text-xs tabular-nums";

  return (
    <Form action={action}>
      <input type="hidden" name="lines" value={payload} />
      <div className="overflow-x-auto rounded-lg bg-white p-4 shadow">
        <table className="w-full min-w-[1400px] text-xs" data-testid="budget-editor">
          <thead>
            <tr className="text-left text-gray-500">
              <th className="pb-2 pr-2">Category</th>
              <th className="pb-2 pr-2">Description</th>
              <th className="pb-2 pr-2">Recoverable</th>
              {MONTHS.map((m) => <th key={m} className="w-20 pb-2 pr-1 text-right">{m}</th>)}
              <th className="w-24 pb-2 text-right">Annual</th>
              <th className="w-32 pb-2 pl-2">Spread annual</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const annual = l.monthly.reduce((s, v) => s + (safeCents(v) || 0), 0);
              return (
                <tr key={l.key} className="align-top" data-testid="budget-line">
                  <td className="py-1 pr-2">
                    <select
                      aria-label={`Line ${i + 1} category`}
                      value={l.category}
                      onChange={(e) => {
                        const c = e.target.value as GlCategory;
                        update(l.key, { category: c, recoverable: c === "NON_RECOVERABLE" ? false : l.recoverable });
                      }}
                      className="w-48 rounded border border-gray-300 px-1.5 py-1"
                    >
                      {GL_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY[c].label}</option>)}
                    </select>
                  </td>
                  <td className="py-1 pr-2"><input aria-label={`Line ${i + 1} description`} value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} className="w-48 rounded border border-gray-300 px-1.5 py-1" /></td>
                  <td className="py-1 pr-2 text-center">
                    <input type="checkbox" aria-label={`Line ${i + 1} recoverable`} checked={l.recoverable} disabled={l.category === "NON_RECOVERABLE"} onChange={(e) => update(l.key, { recoverable: e.target.checked })} />
                  </td>
                  {l.monthly.map((v, m) => (
                    <td key={m} className="py-1 pr-1">
                      <input
                        aria-label={`Line ${i + 1} ${MONTHS[m]}`}
                        value={v}
                        inputMode="decimal"
                        onChange={(e) => update(l.key, { monthly: l.monthly.map((x, j) => (j === m ? e.target.value : x)) })}
                        className={`${input} ${Number.isNaN(safeCents(v)) ? "border-red-400 bg-red-50" : ""}`}
                      />
                    </td>
                  ))}
                  <td className="py-1 text-right font-semibold tabular-nums">{fmtCents(annual, { noCents: true })}</td>
                  <td className="py-1 pl-2">
                    <input
                      aria-label={`Line ${i + 1} spread annual`}
                      placeholder="e.g. 24000"
                      className={input}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        const c = safeCents((e.target as HTMLInputElement).value);
                        if (Number.isNaN(c)) return;
                        update(l.key, { monthly: splitEvenly(c, 12).map(toStr) });
                        (e.target as HTMLInputElement).value = "";
                      }}
                    />
                    <span className="text-[10px] text-gray-400">Enter to spread evenly</span>
                  </td>
                  <td className="py-1 pl-2">
                    <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="text-red-600 hover:underline" aria-label={`Remove line ${i + 1}`}>Remove</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-gray-200 font-semibold">
              <td className="pt-2" colSpan={3}>Total</td>
              {totals.months.map((c, m) => <td key={m} className="pr-1 pt-2 text-right tabular-nums">{fmtCents(c, { noCents: true })}</td>)}
              <td className="pt-2 text-right tabular-nums" data-testid="editor-total">{fmtCents(totals.annual, { noCents: true })}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
        <button
          type="button"
          onClick={() => setLines((ls) => [...ls, { key: `l${seq++}`, category: "LANDSCAPING", description: "", recoverable: true, monthly: Array(12).fill("0") }])}
          className="mt-3 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50"
        >
          + Add line
        </button>
        {totals.bad && <p className="mt-2 text-sm text-red-600">Fix the highlighted amounts (dollars, up to 2 decimals).</p>}
      </div>
      <div className="max-w-2xl"><TextAreaField label="Notes" name="notes" rows={2} defaultValue={notes} mono={false} /></div>
      <div className="flex items-center gap-4">
        <SubmitButton>Save budget</SubmitButton>
        <a href={cancelHref} className="text-sm text-gray-600 hover:text-gray-900">Cancel</a>
      </div>
    </Form>
  );
}
