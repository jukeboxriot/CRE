import type { ReactNode } from "react";
import Link from "next/link";
import { Field, Form, SelectField, SubmitButton, TextAreaField, type FormAction } from "@/components/form";
import { PinPicker, PropertyUnitFields, WorkOrderLocationProvider, type PropertyOption } from "@/components/work-orders/LocationFields";
import { CATEGORIES, PRIORITY_LABEL, STATUS_LABEL, STATUS_ORDER, type WoPriority } from "@/lib/work-orders";
import { WO_PRIORITIES } from "@/lib/validation";

export type WorkOrderDefaults = {
  propertyId?: string;
  unitId?: string | null;
  hvacUnitId?: string | null;
  title?: string;
  description?: string | null;
  category?: string | null;
  status?: string;
  priority?: string;
  vendorId?: string | null;
  assignedToId?: string | null;
  nteAmount?: number | null;
  dueDate?: string;
  scheduledDate?: string;
  vendorResponseDeadline?: string;
  locationDescription?: string | null;
  lat?: number | null;
  lng?: number | null;
};

export default function WorkOrderForm({
  action,
  defaults = {},
  properties,
  vendors,
  users,
  cancelHref,
  submitLabel,
  hidden,
  banner,
}: {
  action: FormAction;
  defaults?: WorkOrderDefaults;
  properties: PropertyOption[];
  vendors: { id: string; name: string; trades: string[] }[];
  users: { id: string; name: string }[];
  cancelHref: string;
  submitLabel: string;
  /** Extra hidden fields, e.g. the checklist item a work order is being created from. */
  hidden?: Record<string, string>;
  banner?: ReactNode;
}) {
  return (
    <Form action={action} className="max-w-4xl">
      {banner}
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <WorkOrderLocationProvider properties={properties} defaults={{ propertyId: defaults.propertyId, unitId: defaults.unitId, hvacUnitId: defaults.hvacUnitId, lat: defaults.lat, lng: defaults.lng }}>
        <PropertyUnitFields />

        <Field label="Title" name="title" required defaultValue={defaults.title} placeholder="Rooftop HVAC unit not cooling" />
        <TextAreaField label="Description" name="description" rows={4} mono={false} defaultValue={defaults.description} />

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <SelectField
            label="Category"
            name="category"
            placeholder="—"
            defaultValue={defaults.category}
            options={[...(defaults.category && !CATEGORIES.includes(defaults.category) ? [defaults.category] : []), ...CATEGORIES].map((c) => ({ value: c, label: c }))}
          />
          <SelectField
            label="Status"
            name="status"
            defaultValue={defaults.status ?? "OPEN"}
            options={STATUS_ORDER.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
          />
          <SelectField
            label="Priority"
            name="priority"
            defaultValue={defaults.priority ?? "MEDIUM"}
            options={WO_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p as WoPriority] }))}
          />
          <SelectField
            label="Vendor"
            name="vendorId"
            placeholder="Unassigned"
            defaultValue={defaults.vendorId}
            options={vendors.map((v) => ({ value: v.id, label: v.trades.length ? `${v.name} (${v.trades.join(", ")})` : v.name }))}
          />
          <SelectField
            label="Assigned to"
            name="assignedToId"
            placeholder="Unassigned"
            defaultValue={defaults.assignedToId}
            options={users.map((u) => ({ value: u.id, label: u.name }))}
          />
          <Field label="NTE amount (USD, not to exceed)" name="nteAmount" type="number" step="0.01" min={0} defaultValue={defaults.nteAmount ?? ""} />
          <Field label="Deadline" name="dueDate" type="date" defaultValue={defaults.dueDate} />
          <Field label="Scheduled date" name="scheduledDate" type="date" defaultValue={defaults.scheduledDate} />
          <Field label="Vendor response deadline" name="vendorResponseDeadline" type="date" defaultValue={defaults.vendorResponseDeadline} />
        </div>

        <fieldset className="rounded-md border border-gray-200 p-4">
          <legend className="px-1 text-sm font-medium text-gray-700">Location</legend>
          <div className="mb-4">
            <Field label="Where on the property" name="locationDescription" defaultValue={defaults.locationDescription} placeholder="Rooftop, northeast corner above Suite 120" />
          </div>
          <PinPicker priorityFieldValue={(defaults.priority as WoPriority) ?? "MEDIUM"} />
        </fieldset>

        <div className="flex items-center gap-4">
          <SubmitButton>{submitLabel}</SubmitButton>
          <Link href={cancelHref} className="text-sm text-gray-600 hover:text-gray-900">Cancel</Link>
        </div>
      </WorkOrderLocationProvider>
    </Form>
  );
}
