import { CheckboxField, Field, Form, SelectField, SubmitButton, TextAreaField, type FormAction } from "@/components/form";
import { CATEGORY, GL_CATEGORIES } from "@/lib/accounting/categories";

export type TermsDefaults = {
  grossUpPct?: string | null;
  adminFeePct?: string | null;
  adminFeeOnTaxesInsurance?: boolean;
  stopType?: string;
  baseYear?: number | null;
  baseYearAmountCents?: number | null;
  expenseStopPsfCents?: number | null;
  capType?: string;
  capPct?: string | null;
  capBaseYear?: number | null;
  capBaseAmountCents?: number | null;
  priorYearControllableCents?: number | null;
  excludedCategories?: string[];
  notes?: string | null;
};

const usd = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2));

export function RecoveryTermsForm({ action, d = {} }: { action: FormAction; d?: TermsDefaults }) {
  const excluded = new Set(d.excludedCategories ?? []);
  return (
    <Form action={action} className="max-w-3xl">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Field label="Gross-up occupancy (%)" name="grossUpPct" defaultValue={d.grossUpPct ?? ""} placeholder="95" hint="Blank = no gross-up of variable expenses" />
        <Field label="Admin fee (%)" name="adminFeePct" defaultValue={d.adminFeePct ?? ""} placeholder="15" hint="On recoverable CAM + R&M" />
        <div className="pt-6"><CheckboxField label="Admin fee also on taxes & insurance" name="adminFeeOnTaxesInsurance" defaultChecked={d.adminFeeOnTaxesInsurance} /></div>
      </div>
      <fieldset className="rounded-md border border-gray-200 p-4">
        <legend className="px-1 text-sm font-medium text-gray-700">Base year / expense stop</legend>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <SelectField label="Type" name="stopType" defaultValue={d.stopType ?? "NONE"} options={[{ value: "NONE", label: "None (full NNN)" }, { value: "BASE_YEAR", label: "Base year" }, { value: "EXPENSE_STOP", label: "Expense stop ($/sq ft)" }]} />
          <Field label="Base year" name="baseYear" type="number" defaultValue={d.baseYear ?? ""} />
          <Field label="Base-year recoverable expenses (USD)" name="baseYearAmount" defaultValue={usd(d.baseYearAmountCents)} hint="Center total for the pools this lease reconciles" />
          <Field label="Expense stop (USD per sq ft / yr)" name="expenseStopPsf" defaultValue={usd(d.expenseStopPsfCents)} />
        </div>
      </fieldset>
      <fieldset className="rounded-md border border-gray-200 p-4">
        <legend className="px-1 text-sm font-medium text-gray-700">Cap on controllable expenses</legend>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <SelectField
            label="Cap type"
            name="capType"
            defaultValue={d.capType ?? "NONE"}
            options={[
              { value: "NONE", label: "No cap" },
              { value: "CUMULATIVE", label: "Cumulative % (compounds from base year)" },
              { value: "NON_CUMULATIVE", label: "Non-cumulative % over last year" },
              { value: "FIXED_AMOUNT", label: "Annual dollar cap" },
            ]}
          />
          <Field label="Cap % per year" name="capPct" defaultValue={d.capPct ?? ""} placeholder="5" />
          <Field label="Cap base year" name="capBaseYear" type="number" defaultValue={d.capBaseYear ?? ""} hint="Cumulative caps" />
          <Field label="Base-year controllable CAM / dollar cap (USD)" name="capBaseAmount" defaultValue={usd(d.capBaseAmountCents)} hint="Tenant's share, per year" />
          <Field label="Last year's controllable CAM charge (USD)" name="priorYearControllable" defaultValue={usd(d.priorYearControllableCents)} hint="Non-cumulative caps" />
        </div>
        <p className="mt-2 text-xs text-gray-500">Controllable = landscaping, parking lot, security, janitorial, management fee, admin fee and R&amp;M. Taxes, insurance, utilities and snow removal are never capped.</p>
      </fieldset>
      <fieldset className="rounded-md border border-gray-200 p-4">
        <legend className="px-1 text-sm font-medium text-gray-700">Excluded categories</legend>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
          {GL_CATEGORIES.filter((c) => CATEGORY[c].pool && c !== "ADMIN_FEE").map((c) => (
            <label key={c} className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" name="excludedCategories" value={c} defaultChecked={excluded.has(c)} className="h-4 w-4 rounded border-gray-300" />
              {CATEGORY[c].label}
            </label>
          ))}
        </div>
      </fieldset>
      <TextAreaField label="Notes" name="notes" rows={2} defaultValue={d.notes} mono={false} />
      <SubmitButton>Save recovery terms</SubmitButton>
    </Form>
  );
}
