"use client";

import { useState } from "react";
import Link from "next/link";
import { Field, Form, SubmitButton, useFormField, useFormValues, type FormAction } from "@/components/form";

const inputCls =
  "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

type Prop = { id: string; name: string; units: { id: string; label: string }[]; workOrders: { id: string; label: string }[] };

function Select({ id, label, value, onChange, children, error, required }: { id: string; label: string; value: string; onChange: (v: string) => void; children: React.ReactNode; error?: string; required?: boolean }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-gray-700">{label}{required ? " *" : ""}</label>
      <select id={id} name={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>{children}</select>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

function Fields({ templates, properties, defaults }: { templates: { id: string; label: string }[]; properties: Prop[]; defaults: Defaults }) {
  const tErr = useFormField("templateId").error, pErr = useFormField("propertyId").error, uErr = useFormField("unitId").error, wErr = useFormField("workOrderId").error;
  const [templateId, setTemplateId] = useState(defaults.templateId ?? "");
  const [propertyId, setPropertyId] = useState(defaults.propertyId ?? "");
  const [unitId, setUnitId] = useState(defaults.unitId ?? "");
  const [workOrderId, setWorkOrderId] = useState(defaults.workOrderId ?? "");
  const prop = properties.find((p) => p.id === propertyId);
  return (
    <>
      <Select id="templateId" label="Template" value={templateId} onChange={setTemplateId} error={tErr} required>
        <option value="">Choose a template…</option>
        {templates.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </Select>
      <Select id="propertyId" label="Property" value={propertyId} onChange={(v) => { setPropertyId(v); setUnitId(""); setWorkOrderId(""); }} error={pErr} required>
        <option value="">Choose a property…</option>
        {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Select>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Select id="unitId" label="Unit (optional)" value={unitId} onChange={setUnitId} error={uErr}>
          <option value="">Whole property</option>
          {(prop?.units ?? []).map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
        </Select>
        <Select id="workOrderId" label="Work order (optional)" value={workOrderId} onChange={setWorkOrderId} error={wErr}>
          <option value="">None</option>
          {(prop?.workOrders ?? []).map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
        </Select>
      </div>
    </>
  );
}

type Defaults = { templateId?: string; propertyId?: string; unitId?: string; workOrderId?: string };

/** React 19 resets the form after an action; remount the controlled selects from the echoed values so a validation error doesn't clear them. */
function KeyedFields(props: { templates: { id: string; label: string }[]; properties: Prop[]; defaults: Defaults }) {
  const echoed = useFormValues();
  return <Fields key={echoed ? JSON.stringify(echoed) : "initial"} {...props} defaults={echoed ? { templateId: echoed.templateId, propertyId: echoed.propertyId, unitId: echoed.unitId, workOrderId: echoed.workOrderId } : props.defaults} />;
}

export default function StartForm({ action, templates, properties, defaults }: { action: FormAction; templates: { id: string; label: string }[]; properties: Prop[]; defaults: Defaults }) {
  return (
    <Form action={action} className="max-w-xl">
      <KeyedFields templates={templates} properties={properties} defaults={defaults} />
      <Field label="Name (optional)" name="name" placeholder="Defaults to template, property and month" />
      <div className="flex items-center gap-4">
        <SubmitButton pendingText="Starting…">Start checklist</SubmitButton>
        <Link href="/checklists" className="text-sm text-gray-600 hover:text-gray-900">Cancel</Link>
      </div>
    </Form>
  );
}
