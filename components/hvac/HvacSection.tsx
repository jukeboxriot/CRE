import Link from "next/link";
import type { HvacRow } from "@/lib/hvac-queries";
import { CLASS_LABEL, HVAC_CLASSES, capacityLabel } from "@/lib/hvac";
import { Card, btnPrimary, linkCls } from "@/components/ui";
import { StatusBadge, SubtypeBadge, UnitThumb } from "./bits";

/** HVAC inventory on the property detail page: A/C and hood ventilation, with subtype badges and a thumbnail each. */
export default function HvacSection({ propertyId, rows }: { propertyId: string; rows: HvacRow[] }) {
  const live = rows.filter((r) => r.status !== "REMOVED");
  const attention = rows.filter((r) => r.status === "NEEDS_REPAIR" || r.status === "OUT_OF_SERVICE").length;
  return (
    <Card className="mt-6" >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3" data-testid="hvac-section">
        <div>
          <h2 className="text-lg font-semibold">HVAC inventory</h2>
          <p className="text-sm text-gray-500">
            {live.length} active unit{live.length === 1 ? "" : "s"}
            {HVAC_CLASSES.map((c) => ` · ${live.filter((r) => r.equipmentClass === c).length} ${CLASS_LABEL[c].toLowerCase()}`).join("")}
            {attention > 0 && <span className="text-red-700"> · {attention} need{attention === 1 ? "s" : ""} attention</span>}
          </p>
        </div>
        <div className="flex items-center gap-4 text-sm">
          <Link href={`/properties/${propertyId}/hvac`} className={linkCls}>Manage inventory</Link>
          <Link href={`/properties/${propertyId}/hvac/new`} className={btnPrimary} data-testid="add-hvac">Add unit</Link>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-gray-500" data-testid="hvac-section-empty">No equipment recorded yet. Add RTUs, split systems, mini splits and hood ventilation with photos of each unit.</p>
      ) : (
        <div className="space-y-5">
          {HVAC_CLASSES.map((c) => {
            const group = rows.filter((r) => r.equipmentClass === c);
            if (!group.length) return null;
            return (
              <div key={c} data-testid={`hvac-group-${c}`}>
                <h3 className="mb-2 text-sm font-semibold text-gray-700">{CLASS_LABEL[c]} <span className="font-normal text-gray-400">({group.length})</span></h3>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {group.map((u) => (
                    <Link key={u.id} href={`/properties/${propertyId}/hvac/${u.id}`} data-testid="hvac-card" data-tag={u.tag} className={`flex gap-3 rounded-lg border border-gray-200 p-3 hover:border-blue-400 hover:bg-blue-50/30 ${u.status === "REMOVED" ? "opacity-60" : ""}`}>
                      <UnitThumb photoId={u.thumbPhotoId} size="h-16 w-24 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-gray-900">{u.tag}</span>
                          <SubtypeBadge subtype={u.subtype} />
                        </div>
                        <div className="mt-0.5 truncate text-xs text-gray-600">{u.suite?.label ?? "Common area"}</div>
                        <div className="truncate text-xs text-gray-500">{[capacityLabel(u), [u.manufacturer, u.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ") || "—"}</div>
                        <div className="mt-1 flex items-center gap-2">
                          <StatusBadge status={u.status} />
                          {u.openWorkOrders > 0 && <span className="text-xs text-amber-700">{u.openWorkOrders} open WO</span>}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
