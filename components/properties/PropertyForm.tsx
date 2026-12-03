import Link from "next/link";
import { Field, Form, SelectField, SubmitButton, type FormAction } from "@/components/form";
import { PROPERTY_TYPES } from "@/lib/validation";
import { num, titleCase } from "@/lib/format";

export type PropertyDefaults = {
  name?: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  propertyType?: string;
  totalSqFt?: number | string | null;
  glaOverride?: number | string | null;
  budgetCam?: number | string | null;
  budgetInsurance?: number | string | null;
  budgetTaxes?: number | string | null;
  budgetRepairs?: number | string | null;
  lat?: number | null;
  lng?: number | null;
};

const val = (v: number | string | null | undefined) => (v != null ? Number(v) : "");

export default function PropertyForm({
  action,
  defaults = {},
  cancelHref,
  submitLabel,
  derivedGla,
}: {
  action: FormAction;
  defaults?: PropertyDefaults;
  cancelHref: string;
  submitLabel: string;
  /** Sum of unit sq ft, shown as a hint for the GLA override. */
  derivedGla?: number;
}) {
  return (
    <Form action={action} className="max-w-3xl">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <Field label="Property name" name="name" required defaultValue={defaults.name} placeholder="Lakeline Plaza" />
        </div>
        <div className="md:col-span-2">
          <Field label="Street address" name="address" required defaultValue={defaults.address} />
        </div>
        <Field label="City" name="city" required defaultValue={defaults.city} />
        <div className="grid grid-cols-2 gap-4">
          <Field label="State" name="state" required defaultValue={defaults.state} placeholder="TX" />
          <Field label="ZIP" name="zip" required defaultValue={defaults.zip} />
        </div>
        <SelectField
          label="Property type"
          name="propertyType"
          required
          defaultValue={defaults.propertyType ?? "retail"}
          options={PROPERTY_TYPES.map((t) => ({ value: t, label: titleCase(t) }))}
        />
        <Field label="Total building sq ft" name="totalSqFt" type="number" step="any" min={1} defaultValue={val(defaults.totalSqFt)} hint="Informational; not used for pro rata shares" />
      </div>

      <fieldset className="rounded-md border border-gray-200 p-4">
        <legend className="px-1 text-sm font-medium text-gray-700">Gross leasable area (GLA)</legend>
        <Field
          label="GLA override (sq ft)"
          name="glaOverride"
          type="number"
          step="any"
          min={1}
          defaultValue={val(defaults.glaOverride)}
          hint={
            derivedGla != null
              ? `Leave blank to use the sum of unit sq ft (currently ${num(derivedGla)} sq ft). Pro rata share = unit sq ft ÷ GLA.`
              : "Leave blank to use the sum of unit sq ft. Pro rata share = unit sq ft ÷ GLA."
          }
        />
      </fieldset>

      <fieldset className="rounded-md border border-gray-200 p-4">
        <legend className="px-1 text-sm font-medium text-gray-700">Budgeted operating expenses (USD per YEAR)</legend>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label="CAM pool" name="budgetCam" type="number" step="0.01" min={0} defaultValue={val(defaults.budgetCam)} />
          <Field label="Insurance" name="budgetInsurance" type="number" step="0.01" min={0} defaultValue={val(defaults.budgetInsurance)} />
          <Field label="Real estate taxes" name="budgetTaxes" type="number" step="0.01" min={0} defaultValue={val(defaults.budgetTaxes)} />
          <Field label="Repairs & maintenance" name="budgetRepairs" type="number" step="0.01" min={0} defaultValue={val(defaults.budgetRepairs)} />
        </div>
        <p className="mt-3 text-xs text-gray-500">
          Annual totals for the whole property. Tenants are billed monthly: budget × their pro rata share ÷ 12, subject to their lease terms.
        </p>
      </fieldset>

      <fieldset className="rounded-md border border-gray-200 p-4">
        <legend className="px-1 text-sm font-medium text-gray-700">Map location (optional)</legend>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label="Latitude" name="lat" type="number" step="any" defaultValue={defaults.lat ?? ""} placeholder="30.2672" hint="-90 to 90" />
          <Field label="Longitude" name="lng" type="number" step="any" defaultValue={defaults.lng ?? ""} placeholder="-97.7431" hint="-180 to 180" />
        </div>
      </fieldset>

      <div className="flex items-center gap-4">
        <SubmitButton>{submitLabel}</SubmitButton>
        <Link href={cancelHref} className="text-sm text-gray-600 hover:text-gray-900">
          Cancel
        </Link>
      </div>
    </Form>
  );
}
