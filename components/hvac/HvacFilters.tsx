import Link from "next/link";
import { CLASS_LABEL, HVAC_CLASSES, HVAC_STATUSES, STATUS_LABEL, SUBTYPES_BY_CLASS, SUBTYPE_LABEL } from "@/lib/hvac";
import type { HvacFilters as F } from "@/lib/hvac-queries";

const sel = "rounded-md border border-gray-300 bg-white px-3 py-2 text-sm";

/** Plain GET form: filters live in the URL, so lists are linkable and need no client state. */
export default function HvacFilters({ basePath, current, suites, properties }: { basePath: string; current: F; suites?: { id: string; label: string }[]; properties?: { id: string; name: string }[] }) {
  const active = !!(current.equipmentClass || current.subtype || current.status || current.unitId || current.q || current.propertyId);
  return (
    <form method="get" action={basePath} className="mb-4 flex flex-wrap items-center gap-2" data-testid="hvac-filters">
      <input name="q" defaultValue={current.q ?? ""} placeholder="Search tag, make, model, serial…" aria-label="Search" className={`${sel} w-64`} />
      {properties && (
        <select name="propertyId" defaultValue={current.propertyId ?? ""} aria-label="Property" className={sel}>
          <option value="">All properties</option>
          {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      <select name="equipmentClass" defaultValue={current.equipmentClass ?? ""} aria-label="Type" className={sel}>
        <option value="">All types</option>
        {HVAC_CLASSES.map((c) => <option key={c} value={c}>{CLASS_LABEL[c]}</option>)}
      </select>
      <select name="subtype" defaultValue={current.subtype ?? ""} aria-label="Subtype" className={sel}>
        <option value="">Any subtype</option>
        {HVAC_CLASSES.map((c) => (
          <optgroup key={c} label={CLASS_LABEL[c]}>
            {SUBTYPES_BY_CLASS[c].map((s) => <option key={s} value={s}>{SUBTYPE_LABEL[s]}</option>)}
          </optgroup>
        ))}
      </select>
      <select name="status" defaultValue={current.status ?? ""} aria-label="Status" className={sel}>
        <option value="">Any status</option>
        {HVAC_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
      </select>
      {suites && (
        <select name="unitId" defaultValue={current.unitId ?? ""} aria-label="Suite" className={sel}>
          <option value="">Any suite</option>
          <option value="none">Common area only</option>
          {suites.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      )}
      <button type="submit" className="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium hover:bg-gray-50">Apply</button>
      {active && <Link href={basePath} className="text-sm text-gray-600 hover:text-gray-900">Reset</Link>}
    </form>
  );
}
