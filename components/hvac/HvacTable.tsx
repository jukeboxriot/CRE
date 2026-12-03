import Link from "next/link";
import type { HvacRow } from "@/lib/hvac-queries";
import { capacityLabel, warrantyState } from "@/lib/hvac";
import { fmtDate } from "@/lib/format";
import { Card, linkCls } from "@/components/ui";
import { ClassBadge, StatusBadge, SubtypeBadge, UnitThumb } from "./bits";

export default function HvacTable({ rows, showProperty, emptyText = "No HVAC units match." }: { rows: HvacRow[]; showProperty?: boolean; emptyText?: string }) {
  if (rows.length === 0) return <Card><p className="text-sm text-gray-600" data-testid="hvac-empty">{emptyText}</p></Card>;
  return (
    <div className="overflow-x-auto rounded-lg bg-white shadow" data-testid="hvac-table">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
          <tr>
            <th className="px-4 py-3">Unit</th>
            <th className="px-4 py-3">Type</th>
            {showProperty && <th className="px-4 py-3">Property</th>}
            <th className="px-4 py-3">Serves</th>
            <th className="px-4 py-3">Make / model</th>
            <th className="px-4 py-3">Capacity</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Warranty</th>
            <th className="px-4 py-3 text-right">Open WOs</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((u) => {
            const href = `/properties/${u.property.id}/hvac/${u.id}`;
            const w = warrantyState(u.warrantyExpiry);
            return (
              <tr key={u.id} data-testid="hvac-row" data-tag={u.tag} data-subtype={u.subtype} className={u.status === "REMOVED" ? "opacity-60" : ""}>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <UnitThumb photoId={u.thumbPhotoId} href={href} />
                    <div>
                      <Link href={href} className={`${linkCls} font-semibold`}>{u.tag}</Link>
                      <div className="text-xs text-gray-500">{u.location ?? "—"}{u.photoCount ? ` · ${u.photoCount} photo${u.photoCount === 1 ? "" : "s"}` : ""}</div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3"><div className="flex flex-wrap gap-1"><ClassBadge equipmentClass={u.equipmentClass} /><SubtypeBadge subtype={u.subtype} /></div></td>
                {showProperty && <td className="px-4 py-3"><Link href={`/properties/${u.property.id}`} className={linkCls}>{u.property.name}</Link></td>}
                <td className="px-4 py-3 text-gray-700">{u.suite?.label ?? <span className="text-gray-400">Common area</span>}</td>
                <td className="px-4 py-3 text-gray-700">{[u.manufacturer, u.model].filter(Boolean).join(" ") || "—"}</td>
                <td className="px-4 py-3 text-gray-700">{capacityLabel(u) ?? "—"}</td>
                <td className="px-4 py-3"><StatusBadge status={u.status} /></td>
                <td className="px-4 py-3 text-xs">
                  {w === "none" ? <span className="text-gray-400">—</span> : <span className={w === "expired" ? "text-red-700" : w === "expiring" ? "text-amber-700" : "text-gray-600"}>{w === "expired" ? "Expired " : ""}{fmtDate(u.warrantyExpiry!)}</span>}
                </td>
                <td className="px-4 py-3 text-right">{u.openWorkOrders ? <span className="font-medium text-amber-700">{u.openWorkOrders}</span> : <span className="text-gray-400">0</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
