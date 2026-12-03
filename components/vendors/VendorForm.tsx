import Link from "next/link";
import { Field, Form, SubmitButton, type FormAction } from "@/components/form";
import { CATEGORIES } from "@/lib/work-orders";

export type VendorDefaults = {
  name?: string;
  trades?: string;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  coiExpiry?: string;
};

export default function VendorForm({
  action,
  defaults = {},
  cancelHref,
  submitLabel,
}: {
  action: FormAction;
  defaults?: VendorDefaults;
  cancelHref: string;
  submitLabel: string;
}) {
  return (
    <Form action={action} className="max-w-xl">
      <Field label="Vendor name" name="name" required defaultValue={defaults.name} />
      <Field
        label="Trades"
        name="trades"
        defaultValue={defaults.trades}
        placeholder="HVAC, Refrigeration"
        hint={`Comma-separated. Common: ${CATEGORIES.slice(0, 7).join(", ")}…`}
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Contact name" name="contactName" defaultValue={defaults.contactName} />
        <Field label="Phone" name="phone" defaultValue={defaults.phone} />
        <Field label="Email" name="email" defaultValue={defaults.email} />
        <Field label="Insurance (COI) expires" name="coiExpiry" type="date" defaultValue={defaults.coiExpiry} />
      </div>
      <div className="flex items-center gap-4">
        <SubmitButton>{submitLabel}</SubmitButton>
        <Link href={cancelHref} className="text-sm text-gray-600 hover:text-gray-900">Cancel</Link>
      </div>
    </Form>
  );
}
