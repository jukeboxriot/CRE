"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Field, Form, SelectField, SubmitButton, TextAreaField, useFormField, useFormValues, type FormAction } from "@/components/form";
import {
  CLASS_LABEL,
  HEAT_LABEL,
  HEAT_TYPES,
  HVAC_CLASSES,
  HVAC_STATUSES,
  REFRIGERANTS,
  STATUS_LABEL,
  SUBTYPES_BY_CLASS,
  SUBTYPE_HINT,
  SUBTYPE_LABEL,
  classOf,
  isHvacSubtype,
  type HvacClass,
  type HvacSubtype,
} from "@/lib/hvac";
import { cn } from "@/lib/utils";

export type HvacDefaults = Partial<Record<
  "tag" | "equipmentClass" | "subtype" | "unitId" | "manufacturer" | "model" | "serialNumber" | "tonnage" | "cfm" | "heatType" | "refrigerant" | "installDate" | "warrantyExpiry" | "location" | "status" | "lastServiceDate" | "notes",
  string | null
>>;

const input = "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

type Props = {
  action: FormAction;
  suites: { id: string; label: string }[];
  /** Next free tag per subtype, e.g. { RTU: "RTU-3" } */
  suggestedTags: Partial<Record<HvacSubtype, string>>;
  defaults?: HvacDefaults;
  cancelHref: string;
  submitLabel: string;
};

/** Remounts from the echoed values after a validation error so React 19's form reset doesn't wipe the class / subtype / tag. */
export default function HvacUnitForm(props: Props) {
  return (
    <Form action={props.action} className="max-w-3xl">
      <Keyed {...props} />
    </Form>
  );
}

function Keyed(props: Props) {
  const echo = useFormValues();
  return <Fields key={echo ? `e:${echo.subtype}|${echo.equipmentClass}|${echo.tag}` : "init"} {...props} echo={echo} />;
}

function Fields({ suites, suggestedTags, defaults = {}, cancelHref, submitLabel, echo }: Props & { echo: Record<string, string> | undefined }) {
  const v = (k: keyof HvacDefaults) => (echo ? echo[k] : defaults[k]) ?? "";
  const initialSubtype = isHvacSubtype(v("subtype")) ? (v("subtype") as HvacSubtype) : null;
  const [equipmentClass, setClass] = useState<HvacClass>(initialSubtype ? classOf(initialSubtype) : v("equipmentClass") === "HOOD" ? "HOOD" : "AC");
  const [subtype, setSubtype] = useState<HvacSubtype | null>(initialSubtype);
  const [tag, setTag] = useState(v("tag"));
  const touched = useRef(!!v("tag"));
  const tagErr = useFormField("tag").error;
  const subtypeErr = useFormField("subtype").error;
  const classErr = useFormField("equipmentClass").error;

  const suggest = (s: HvacSubtype | null) => {
    if (s && !touched.current) setTag(suggestedTags[s] ?? "");
  };
  const pickClass = (c: HvacClass) => {
    if (c === equipmentClass) return;
    setClass(c);
    setSubtype(null); // a subtype from the other class is never valid
    if (!touched.current) setTag("");
  };
  const pickSubtype = (s: HvacSubtype) => {
    setSubtype(s);
    suggest(s);
  };
  const hood = equipmentClass === "HOOD";

  return (
    <>
      <fieldset>
        <legend className="mb-1 block text-sm font-medium text-gray-700">Equipment type *</legend>
        <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Equipment class">
          {HVAC_CLASSES.map((c) => (
            <label key={c} className={cn("cursor-pointer rounded-lg border px-4 py-3 text-sm", equipmentClass === c ? "border-blue-600 bg-blue-50 ring-1 ring-blue-600" : "border-gray-300 bg-white hover:bg-gray-50")}>
              <input type="radio" name="equipmentClass" value={c} checked={equipmentClass === c} onChange={() => pickClass(c)} className="sr-only" data-testid={`class-${c}`} />
              <span className="block font-semibold">{CLASS_LABEL[c]}</span>
              <span className="block text-xs text-gray-500">{c === "AC" ? "RTU, split system or mini split" : "Exhaust or make-up air"}</span>
            </label>
          ))}
        </div>
        {classErr && <p className="mt-1 text-xs text-red-600">{classErr}</p>}
        <div className="mt-3" data-testid="subtype-options" data-class={equipmentClass}>
          <div className="mb-1 text-sm font-medium text-gray-700">{hood ? "Hood ventilation type *" : "A/C type *"}</div>
          <div className="flex flex-wrap gap-3" role="radiogroup" aria-label="Subtype">
            {SUBTYPES_BY_CLASS[equipmentClass].map((s) => (
              <label key={s} className={cn("cursor-pointer rounded-md border px-3 py-2 text-sm", subtype === s ? "border-blue-600 bg-blue-50 ring-1 ring-blue-600" : "border-gray-300 bg-white hover:bg-gray-50")}>
                <input type="radio" name="subtype" value={s} checked={subtype === s} onChange={() => pickSubtype(s)} className="sr-only" data-testid={`subtype-${s}`} />
                <span className="block font-medium">{SUBTYPE_LABEL[s]}</span>
                <span className="block text-xs text-gray-500">{SUBTYPE_HINT[s]}</span>
              </label>
            ))}
          </div>
          {subtypeErr && <p className="mt-1 text-xs text-red-600" data-testid="subtype-error">{subtypeErr}</p>}
        </div>
      </fieldset>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="tag" className="mb-1 block text-sm font-medium text-gray-700">Tag / label *</label>
          <input id="tag" name="tag" value={tag} onChange={(e) => { touched.current = true; setTag(e.target.value); }} placeholder="RTU-1" className={cn(input, tagErr && "border-red-400")} />
          {tagErr ? <p className="mt-1 text-xs text-red-600">{tagErr}</p> : <p className="mt-1 text-xs text-gray-500">As marked on the unit or the roof plan. Unique per property.</p>}
        </div>
        <SelectField label="Serves suite (tenant)" name="unitId" placeholder="Common area / landlord equipment" defaultValue={v("unitId")} options={suites.map((s) => ({ value: s.id, label: s.label }))} />
        <Field label="Manufacturer" name="manufacturer" defaultValue={v("manufacturer")} placeholder="Carrier, Trane, Lennox, Greenheck…" />
        <Field label="Model" name="model" defaultValue={v("model")} />
        <Field label="Serial number" name="serialNumber" defaultValue={v("serialNumber")} />
        {hood ? (
          <Field label="Airflow (CFM)" name="cfm" type="number" step="1" min={1} defaultValue={v("cfm")} hint="Rated airflow from the data plate" />
        ) : (
          <Field label="Capacity (tons)" name="tonnage" type="number" step="0.1" min={0.1} defaultValue={v("tonnage")} hint="Nominal cooling tons, e.g. 5 or 7.5" />
        )}
        <SelectField label={HEAT_LABEL[equipmentClass]} name="heatType" placeholder="—" defaultValue={v("heatType")} options={HEAT_TYPES[equipmentClass].map((h) => ({ value: h, label: h }))} />
        {!hood && <SelectField label="Refrigerant" name="refrigerant" placeholder="—" defaultValue={v("refrigerant")} options={REFRIGERANTS.map((r) => ({ value: r, label: r }))} />}
        <Field label="Location" name="location" defaultValue={v("location")} placeholder={hood ? "Roof above kitchen" : "Roof, NW corner"} />
        <SelectField label="Status" name="status" defaultValue={v("status") || "ACTIVE"} options={HVAC_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))} />
        <Field label="Install date" name="installDate" type="date" defaultValue={v("installDate")} />
        <Field label="Warranty expires" name="warrantyExpiry" type="date" defaultValue={v("warrantyExpiry")} />
        <Field label="Last service" name="lastServiceDate" type="date" defaultValue={v("lastServiceDate")} />
      </div>
      <TextAreaField label="Notes" name="notes" rows={3} mono={false} defaultValue={v("notes")} />
      <div className="flex items-center gap-4">
        <SubmitButton>{submitLabel}</SubmitButton>
        <Link href={cancelHref} className="text-sm text-gray-600 hover:text-gray-900">Cancel</Link>
      </div>
    </>
  );
}
