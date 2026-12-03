import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { fmtDate } from "@/lib/format";
import { capacityLabel, warrantyState, CLASS_LABEL, HEAT_LABEL } from "@/lib/hvac";
import { suiteLabel } from "@/lib/hvac-queries";
import { loadPhotoViews } from "@/lib/photos/queries";
import { DeleteButton } from "@/components/form";
import { Badge, Card, PageHeader, btnPrimary, btnSecondary, linkCls } from "@/components/ui";
import { ClassBadge, StatusBadge, SubtypeBadge } from "@/components/hvac/bits";
import { PriorityBadge, StatusBadge as WoStatusBadge } from "@/components/work-orders/badges";
import PhotoSection from "@/components/photos/PhotoSection";
import ExistingPhotoPicker from "@/components/photos/ExistingPhotoPicker";
import { deleteHvacUnit } from "../../../../hvac/actions";

const TAG_OPTIONS = [
  { value: "data plate", label: "Data plate" },
  { value: "unit", label: "Whole unit" },
  { value: "nameplate close-up", label: "Close-up" },
  { value: "issue", label: "Issue / damage" },
];

export default async function HvacDetailPage({ params }: { params: Promise<{ id: string; hvacId: string }> }) {
  const { id, hvacId } = await params;
  const org = await getOrganization();
  const u = await prisma.hvacUnit.findFirst({
    where: { id: hvacId, propertyId: id, organizationId: org.id },
    include: {
      property: { select: { id: true, name: true } },
      unit: { select: { id: true, unitNumber: true, name: true } },
      workOrders: { orderBy: { createdAt: "desc" }, select: { id: true, title: true, status: true, priority: true, createdAt: true, category: true } },
      _count: { select: { photos: true, photoLinks: true } },
    },
  });
  if (!u) notFound();
  const tonnage = u.tonnage === null ? null : Number(u.tonnage);
  const cap = capacityLabel({ equipmentClass: u.equipmentClass, tonnage, cfm: u.cfm });
  const w = warrantyState(u.warrantyExpiry);

  // Photos from the property / its suites that this unit could link (no copies are made).
  const pickable = await loadPhotoViews(
    { organizationId: org.id, propertyId: id, hvacUnitId: null, workOrderId: null, hvacLinks: { none: { hvacUnitId: hvacId } } },
    { take: 200, newestFirst: true },
  );
  const photoNote = [
    u._count.photos ? `${u._count.photos} photo${u._count.photos === 1 ? "" : "s"} uploaded to this unit will be deleted (unless a work order or another unit still shows ${u._count.photos === 1 ? "it" : "them"})` : "",
    u._count.photoLinks ? `${u._count.photoLinks} linked photo${u._count.photoLinks === 1 ? " is" : "s are"} NOT deleted: ${u._count.photoLinks === 1 ? "it stays" : "they stay"} where ${u._count.photoLinks === 1 ? "it was" : "they were"} stored` : "",
    u.workOrders.length ? `${u.workOrders.length} work order${u.workOrders.length === 1 ? "" : "s"} will be kept but lose the equipment link` : "",
  ].filter(Boolean).join("; ");

  const rows: [string, React.ReactNode][] = [
    ["Type", <span key="t" className="flex gap-1"><ClassBadge equipmentClass={u.equipmentClass} /><SubtypeBadge subtype={u.subtype} /></span>],
    ["Serves", u.unit ? <Link key="s" href={`/properties/${id}/units/${u.unit.id}`} className={linkCls}>{suiteLabel(u.unit)}</Link> : "Common area / landlord equipment"],
    ["Location", u.location ?? "—"],
    ["Manufacturer", u.manufacturer ?? "—"],
    ["Model", u.model ?? "—"],
    ["Serial number", u.serialNumber ?? "—"],
    [u.equipmentClass === "AC" ? "Capacity" : "Airflow", cap ?? "—"],
    [HEAT_LABEL[u.equipmentClass], u.heatType ?? "—"],
    ...(u.equipmentClass === "AC" ? ([["Refrigerant", u.refrigerant ?? "—"]] as [string, React.ReactNode][]) : []),
    ["Installed", u.installDate ? fmtDate(u.installDate) : "—"],
    ["Warranty", u.warrantyExpiry ? <span key="w" className={w === "expired" ? "text-red-700" : w === "expiring" ? "text-amber-700" : ""}>{fmtDate(u.warrantyExpiry)}{w === "expired" ? " (expired)" : w === "expiring" ? " (expiring soon)" : ""}</span> : "—"],
    ["Last service", u.lastServiceDate ? fmtDate(u.lastServiceDate) : "—"],
  ];

  return (
    <div>
      <p className="mb-2 text-sm"><Link href={`/properties/${id}/hvac`} className={linkCls}>← HVAC inventory · {u.property.name}</Link></p>
      <PageHeader
        title={u.tag}
        sub={<span className="flex flex-wrap items-center gap-2">{CLASS_LABEL[u.equipmentClass]} · <SubtypeBadge subtype={u.subtype} /> <StatusBadge status={u.status} /></span>}
        actions={
          <>
            <Link href={`/work-orders/new?propertyId=${id}&hvacUnitId=${hvacId}`} className={btnPrimary} data-testid="new-wo-for-unit">New work order</Link>
            <Link href={`/properties/${id}/hvac/${hvacId}/edit`} className={btnSecondary}>Edit</Link>
            <DeleteButton action={deleteHvacUnit.bind(null, id, hvacId)} confirmMessage={`Delete ${u.tag}? ${photoNote ? photoNote + "." : ""}`} label="Delete unit" />
          </>
        }
      />

      <Card>
        <dl className="grid grid-cols-1 gap-x-8 gap-y-3 text-sm md:grid-cols-2 xl:grid-cols-3" data-testid="hvac-specs">
          {rows.map(([k, v]) => (
            <div key={k}><dt className="text-xs uppercase text-gray-500">{k}</dt><dd className="mt-0.5 text-gray-900">{v}</dd></div>
          ))}
        </dl>
        {u.notes && <p className="mt-4 whitespace-pre-wrap border-t border-gray-100 pt-3 text-sm text-gray-700">{u.notes}</p>}
      </Card>

      <PhotoSection
        title="Photos"
        where={{ organizationId: org.id }}
        hvacUnitId={hvacId}
        target={{ hvacUnitId: hvacId }}
        tagOptions={TAG_OPTIONS}
        extra={<ExistingPhotoPicker hvacUnitId={hvacId} photos={pickable} />}
        testId="hvac-photo-grid"
        emptyText="No photos yet. Take or upload a picture of the unit and its data plate."
      />

      <Card className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">Work order history <span className="text-sm font-normal text-gray-400">({u.workOrders.length})</span></h2>
        {u.workOrders.length === 0 ? (
          <p className="text-sm text-gray-500" data-testid="hvac-wo-empty">No work orders reference this unit yet.</p>
        ) : (
          <table className="w-full text-sm" data-testid="hvac-wo-history">
            <thead className="text-left text-xs uppercase text-gray-500"><tr><th className="py-2">Work order</th><th className="py-2">Status</th><th className="py-2">Priority</th><th className="py-2">Opened</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {u.workOrders.map((wo) => (
                <tr key={wo.id}>
                  <td className="py-2"><Link href={`/work-orders/${wo.id}`} className={linkCls}>{wo.title}</Link>{wo.category && <Badge tone="gray">{wo.category}</Badge>}</td>
                  <td className="py-2"><WoStatusBadge status={wo.status} /></td>
                  <td className="py-2"><PriorityBadge priority={wo.priority} /></td>
                  <td className="py-2 text-gray-600">{fmtDate(wo.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
