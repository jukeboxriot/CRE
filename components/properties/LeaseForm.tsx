import Link from "next/link";
import { CheckboxField, Field, Form, SelectField, SubmitButton, TextAreaField, type FormAction } from "@/components/form";
import { LEASE_TYPES } from "@/lib/validation";
import { titleCase } from "@/lib/format";

export type LeaseDefaults = {
  tenantName?: string;
  leaseType?: string;
  startDate?: string;
  endDate?: string;
  baseRent?: number | string | null;
  camEstimate?: number | string | null;
  taxEstimate?: number | string | null;
  insuranceEst?: number | string | null;
  percentageRent?: boolean;
  criticalDates?: string;
  notes?: string | null;
};

const val = (v: number | string | null | undefined) => (v != null ? Number(v) : "");

export default function LeaseForm({
  action,
  defaults = {},
  cancelHref,
  submitLabel,
}: {
  action: FormAction;
  defaults?: LeaseDefaults;
  cancelHref: string;
  submitLabel: string;
}) {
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
        <legend className="px-1 text-sm font-medium text-gray-700">Monthly amounts (USD per month)</legend>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label="Base rent" name="baseRent" type="number" step="0.01" min={0} required defaultValue={val(defaults.baseRent)} />
          <Field label="CAM estimate" name="camEstimate" type="number" step="0.01" min={0} defaultValue={val(defaults.camEstimate)} />
          <Field label="Property tax estimate" name="taxEstimate" type="number" step="0.01" min={0} defaultValue={val(defaults.taxEstimate)} />
          <Field label="Insurance estimate" name="insuranceEst" type="number" step="0.01" min={0} defaultValue={val(defaults.insuranceEst)} />
        </div>
        <div className="mt-4">
          <CheckboxField
            label="Percentage rent applies"
            name="percentageRent"
            defaultChecked={defaults.percentageRent}
            hint="Flag only; breakpoint and percentage aren't modeled yet."
          />
        </div>
      </fieldset>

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
