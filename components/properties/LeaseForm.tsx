import Link from "next/link";
import { CheckboxField, Field, Form, SelectField, SubmitButton, TextAreaField, type FormAction } from "@/components/form";
import { CAP_TYPES, CHARGE_METHODS, LEASE_TYPES } from "@/lib/validation";
import { money, num, pct, titleCase } from "@/lib/format";

export type LeaseDefaults = {
  tenantName?: string;
  leaseType?: string;
  startDate?: string;
  endDate?: string;
  baseRent?: number | string | null;
  proRataOverridePct?: number | string | null;
  camMethod?: string;
  camFixedMonthly?: number | string | null;
  insuranceMethod?: string;
  insuranceFixedMonthly?: number | string | null;
  taxMethod?: string;
  taxFixedMonthly?: number | string | null;
  repairMethod?: string;
  repairFixedMonthly?: number | string | null;
  camCapType?: string;
  camCapAmount?: number | string | null;
  camCapIncreasePct?: number | string | null;
  camCapBaseYear?: number | null;
  repairCapAnnual?: number | string | null;
  percentageRent?: boolean;
  securityDeposit?: number | string | null;
  criticalDates?: string;
  notes?: string | null;
};

const val = (v: number | string | null | undefined) => (v != null ? Number(v) : "");

const methodOptions = CHARGE_METHODS.map((m) => ({
  value: m,
  label: m === "PRO_RATA" ? "Pro rata (default)" : m === "FIXED" ? "Fixed monthly amount" : "Not charged",
}));

function ChargeRow({
  label,
  methodName,
  fixedName,
  method,
  fixed,
}: {
  label: string;
  methodName: string;
  fixedName: string;
  method?: string;
  fixed?: number | string | null;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <SelectField label={`${label}: method`} name={methodName} options={methodOptions} defaultValue={method ?? "PRO_RATA"} />
      <Field label={`${label}: fixed amount (USD / month)`} name={fixedName} type="number" step="0.01" min={0} defaultValue={val(fixed)} hint="Only used when the method is Fixed" />
    </div>
  );
}

export default function LeaseForm({
  action,
  defaults = {},
  cancelHref,
  submitLabel,
  shareInfo,
}: {
  action: FormAction;
  defaults?: LeaseDefaults;
  cancelHref: string;
  submitLabel: string;
  /** Context for the pro rata hint: unit sq ft, property GLA and its annual budgets. */
  shareInfo?: { unitSqFt: number | null; gla: number; budgetTotal: number };
}) {
  const defaultShare = shareInfo && shareInfo.unitSqFt && shareInfo.gla > 0 ? Math.min(1, shareInfo.unitSqFt / shareInfo.gla) : null;
  return (
    <Form action={action} className="max-w-3xl">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Tenant" name="tenantName" required defaultValue={defaults.tenantName} />
        <SelectField
          label="Lease type"
          name="leaseType"
          required
          defaultValue={defaults.leaseType ?? "NNN"}
          options={LEASE_TYPES.map((t) => ({ value: t, label: t === "NNN" ? "NNN (triple net)" : titleCase(t) }))}
        />
        <Field label="Start date" name="startDate" type="date" required defaultValue={defaults.startDate} />
        <Field label="End date" name="endDate" type="date" defaultValue={defaults.endDate} hint="Leave blank for month-to-month / open-ended" />
      </div>

      <fieldset className="rounded-md border border-gray-200 p-4">
        <legend className="px-1 text-sm font-medium text-gray-700">Base rent</legend>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label="Base rent (USD per MONTH)" name="baseRent" type="number" step="0.01" min={0} required defaultValue={val(defaults.baseRent)} />
          <Field label="Security deposit (USD held)" name="securityDeposit" type="number" step="0.01" min={0} defaultValue={val(defaults.securityDeposit)} hint="Shown on the rent roll" />
        </div>
      </fieldset>

      <fieldset className="rounded-md border border-gray-200 p-4">
        <legend className="px-1 text-sm font-medium text-gray-700">Pro rata share</legend>
        <p className="mb-3 text-sm text-gray-600">
          {defaultShare != null && shareInfo ? (
            <>
              Default share: {num(shareInfo.unitSqFt!)} sq ft ÷ {num(shareInfo.gla)} sq ft GLA = <strong>{(defaultShare * 100).toFixed(2)}%</strong>
              {shareInfo.budgetTotal > 0 && <> of the property&apos;s {money(shareInfo.budgetTotal)}/yr budget</>}.
            </>
          ) : (
            <>Default share is the unit&apos;s sq ft ÷ the property&apos;s GLA. Enter unit sq ft (and property budgets) to see it.</>
          )}
        </p>
        <div className="max-w-xs">
          <Field
            label="Manual share override (%)"
            name="proRataOverridePct"
            type="number"
            step="0.0001"
            min={0}
            defaultValue={val(defaults.proRataOverridePct)}
            hint={defaultShare != null ? `Leave blank to use ${pct(defaultShare)}` : "Leave blank to compute from sq ft"}
          />
        </div>
      </fieldset>

      <fieldset className="space-y-4 rounded-md border border-gray-200 p-4">
        <legend className="px-1 text-sm font-medium text-gray-700">Monthly charges (determined by this lease)</legend>
        <ChargeRow label="CAM" methodName="camMethod" fixedName="camFixedMonthly" method={defaults.camMethod} fixed={defaults.camFixedMonthly} />
        <ChargeRow label="Insurance" methodName="insuranceMethod" fixedName="insuranceFixedMonthly" method={defaults.insuranceMethod} fixed={defaults.insuranceFixedMonthly} />
        <ChargeRow label="Real estate taxes" methodName="taxMethod" fixedName="taxFixedMonthly" method={defaults.taxMethod} fixed={defaults.taxFixedMonthly} />
        <ChargeRow label="Repairs & maintenance" methodName="repairMethod" fixedName="repairFixedMonthly" method={defaults.repairMethod} fixed={defaults.repairFixedMonthly} />
      </fieldset>

      <fieldset className="space-y-4 rounded-md border border-gray-200 p-4">
        <legend className="px-1 text-sm font-medium text-gray-700">Caps (apply to pro rata charges only)</legend>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <SelectField
            label="CAM cap"
            name="camCapType"
            defaultValue={defaults.camCapType ?? "NONE"}
            options={CAP_TYPES.map((t) => ({
              value: t,
              label: t === "NONE" ? "No cap" : t === "ANNUAL_AMOUNT" ? "Annual dollar cap" : "% annual increase over a base year",
            }))}
          />
          <Field
            label="Cap amount (USD per YEAR)"
            name="camCapAmount"
            type="number"
            step="0.01"
            min={0}
            defaultValue={val(defaults.camCapAmount)}
            hint="Annual cap, or the base-year annual CAM for % increase caps"
          />
          <Field label="Allowed annual increase (%)" name="camCapIncreasePct" type="number" step="0.01" min={0} defaultValue={val(defaults.camCapIncreasePct)} hint="Only for % increase caps" />
          <Field label="Base year" name="camCapBaseYear" type="number" step="1" defaultValue={defaults.camCapBaseYear ?? ""} placeholder="2025" hint="Only for % increase caps" />
        </div>
        <div className="max-w-xs">
          <Field label="Repairs & maintenance cap (USD per YEAR)" name="repairCapAnnual" type="number" step="0.01" min={0} defaultValue={val(defaults.repairCapAnnual)} hint="Blank = no cap" />
        </div>
        <p className="text-xs text-gray-500">
          A % increase cap limits annual CAM to base-year CAM × (1 + increase)<sup>years since base year</sup>. Taxes and insurance have no caps.
        </p>
      </fieldset>

      <CheckboxField
        label="Percentage rent applies"
        name="percentageRent"
        defaultChecked={defaults.percentageRent}
        hint="Flag only; breakpoint and percentage aren't modeled yet."
      />

      <TextAreaField
        label="Critical dates"
        name="criticalDates"
        rows={4}
        defaultValue={defaults.criticalDates}
        placeholder={"2027-06-30 | Renewal option notice due\n2028-01-01 | Rent escalation 3%"}
        hint="One per line: YYYY-MM-DD | Label"
      />
      <TextAreaField label="Notes" name="notes" rows={3} defaultValue={defaults.notes} />

      <div className="flex items-center gap-4">
        <SubmitButton>{submitLabel}</SubmitButton>
        <Link href={cancelHref} className="text-sm text-gray-600 hover:text-gray-900">
          Cancel
        </Link>
      </div>
    </Form>
  );
}
