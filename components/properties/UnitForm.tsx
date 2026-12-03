import Link from "next/link";
import { Field, Form, SelectField, SubmitButton, type FormAction } from "@/components/form";
import { UNIT_TYPES } from "@/lib/validation";
import { titleCase } from "@/lib/format";

export type UnitDefaults = { unitNumber?: string; name?: string | null; sqFt?: number | string | null; unitType?: string | null };

export default function UnitForm({
  action,
  defaults = {},
  cancelHref,
  submitLabel,
}: {
  action: FormAction;
  defaults?: UnitDefaults;
  cancelHref: string;
  submitLabel: string;
}) {
  return (
    <Form action={action} className="max-w-xl">
      <Field label="Suite number" name="unitNumber" required defaultValue={defaults.unitNumber} placeholder="101" />
      <Field label="Name" name="name" defaultValue={defaults.name} placeholder="Main Dining" hint="Optional label, e.g. Suite 101 or Main Dining" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Square feet" name="sqFt" type="number" step="any" min={1} defaultValue={defaults.sqFt != null ? Number(defaults.sqFt) : ""} />
        <SelectField
          label="Unit type"
          name="unitType"
          placeholder="—"
          defaultValue={defaults.unitType}
          options={UNIT_TYPES.map((t) => ({ value: t, label: titleCase(t) }))}
        />
      </div>
      <p className="text-xs text-gray-500">
        Occupancy status is derived from the unit&apos;s leases: occupied while a lease is active, otherwise vacant.
      </p>
      <div className="flex items-center gap-4">
        <SubmitButton>{submitLabel}</SubmitButton>
        <Link href={cancelHref} className="text-sm text-gray-600 hover:text-gray-900">
          Cancel
        </Link>
      </div>
    </Form>
  );
}
