import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { getWorkOrderPins } from "@/lib/location";
import { startOfTodayUtc } from "@/lib/calc";
import { fmtDate, money } from "@/lib/format";
import {
  OPEN_STATUSES,
  PRIORITY_COLOR,
  PRIORITY_LABEL,
  STATUS_LABEL,
  STATUS_ORDER,
  isOverdue,
  type WoPriority,
  type WoStatus,
} from "@/lib/work-orders";
import { WO_PRIORITIES } from "@/lib/validation";
import { Map as PinMap } from "@/components/maps/Map";
import { OverdueBadge, PriorityBadge, PriorityLegend, StatusBadge } from "@/components/work-orders/badges";
import { Card, PageHeader, btnPrimary, btnSecondary, linkCls } from "@/components/ui";
import { cn } from "@/lib/utils";

type SP = { status?: string; priority?: string; property?: string; vendor?: string; q?: string; sort?: string; view?: string };

const sel = "rounded-md border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

export default async function WorkOrdersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const status = sp.status ?? "active";
  const sort = sp.sort ?? "due";
  const view = sp.view === "map" ? "map" : "list";
  const q = sp.q?.trim() ?? "";
  const org = await getOrganization();
  const today = startOfTodayUtc();

  const where: Prisma.WorkOrderWhereInput = { organizationId: org.id };
  if (status === "active") where.status = { in: OPEN_STATUSES };
  else if (status === "overdue") {
    where.status = { in: OPEN_STATUSES };
    where.dueDate = { lt: today };
  } else if (status !== "all" && (STATUS_ORDER as string[]).includes(status)) where.status = status as WoStatus;
  if (sp.priority && (WO_PRIORITIES as readonly string[]).includes(sp.priority)) where.priority = sp.priority as WoPriority;
  if (sp.property) where.propertyId = sp.property;
  if (sp.vendor === "none") where.vendorId = null;
  else if (sp.vendor) where.vendorId = sp.vendor;
  if (q) {
    const contains = { contains: q, mode: "insensitive" as const };
    where.OR = [
      { title: contains },
      { description: contains },
      { locationDescription: contains },
      { category: contains },
      { property: { name: contains } },
      { vendor: { name: contains } },
      { unit: { unitNumber: contains } },
    ];
  }

  const dueAsc = { dueDate: { sort: "asc" as const, nulls: "last" as const } };
  const orderBy: Prisma.WorkOrderOrderByWithRelationInput[] =
    sort === "priority" ? [{ priority: "desc" }, dueAsc] : sort === "newest" ? [{ createdAt: "desc" }] : [dueAsc, { priority: "desc" }];

  const [workOrders, properties, vendors, pins] = await Promise.all([
    prisma.workOrder.findMany({
      where,
      orderBy,
      include: { property: { select: { id: true, name: true } }, unit: { select: { unitNumber: true } }, vendor: { select: { name: true } } },
    }),
    prisma.property.findMany({ where: { organizationId: org.id }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.vendor.findMany({ where: { organizationId: org.id }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getWorkOrderPins(org.id),
  ]);

  const overdueCount = workOrders.filter((w) => isOverdue(w)).length;
  const mapPins = workOrders.flatMap((w) => {
    const pin = pins.get(w.id);
    return pin
      ? [{ id: w.id, lat: pin.lat, lng: pin.lng, color: PRIORITY_COLOR[w.priority], title: `${w.title} (${PRIORITY_LABEL[w.priority]}) — ${w.property.name}`, href: `/work-orders/${w.id}` }]
      : [];
  });
  const unpinned = workOrders.length - mapPins.length;

  const href = (over: Partial<SP>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...over })) if (v) p.set(k, v);
    const s = p.toString();
    return `/work-orders${s ? `?${s}` : ""}`;
  };
  const filtered = !!(sp.priority || sp.property || sp.vendor || q || (sp.status && sp.status !== "active"));

  return (
    <div>
      <PageHeader
        title="Work Orders"
        sub={`${workOrders.length} work order${workOrders.length === 1 ? "" : "s"}${overdueCount ? ` · ${overdueCount} overdue` : ""}`}
        actions={<Link href="/work-orders/new" className={btnPrimary}>New work order</Link>}
      />

      <form action="/work-orders" className="mb-4 flex flex-wrap items-center gap-2" data-testid="wo-filters">
        {view === "map" && <input type="hidden" name="view" value="map" />}
        <input type="search" name="q" defaultValue={q} placeholder="Search title, property, vendor…" className={cn(sel, "w-64")} />
        <select name="status" defaultValue={status} className={sel} aria-label="Status">
          <option value="active">Open (all active)</option>
          <option value="overdue">Overdue</option>
          <option value="all">All statuses</option>
          {STATUS_ORDER.map((s) => (
            <option key={s} value={s}>{STATUS_LABEL[s]}</option>
          ))}
        </select>
        <select name="priority" defaultValue={sp.priority ?? ""} className={sel} aria-label="Priority">
          <option value="">Any priority</option>
          {WO_PRIORITIES.map((p) => (
            <option key={p} value={p}>{PRIORITY_LABEL[p as WoPriority]}</option>
          ))}
        </select>
        <select name="property" defaultValue={sp.property ?? ""} className={sel} aria-label="Property">
          <option value="">All properties</option>
          {properties.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <select name="vendor" defaultValue={sp.vendor ?? ""} className={sel} aria-label="Vendor">
          <option value="">Any vendor</option>
          <option value="none">Unassigned</option>
          {vendors.map((v) => (
            <option key={v.id} value={v.id}>{v.name}</option>
          ))}
        </select>
        <select name="sort" defaultValue={sort} className={sel} aria-label="Sort">
          <option value="due">Sort: deadline</option>
          <option value="priority">Sort: priority</option>
          <option value="newest">Sort: newest</option>
        </select>
        <button type="submit" className={btnSecondary}>Apply</button>
        {filtered && <Link href={view === "map" ? "/work-orders?view=map" : "/work-orders"} className="text-sm text-gray-600 hover:text-gray-900">Reset</Link>}
      </form>

      <div className="mb-4 inline-flex overflow-hidden rounded-md border border-gray-300 text-sm">
        <Link href={href({ view: "" })} className={cn("px-4 py-1.5", view === "list" ? "bg-gray-900 text-white" : "bg-white text-gray-700 hover:bg-gray-50")}>List</Link>
        <Link href={href({ view: "map" })} className={cn("px-4 py-1.5", view === "map" ? "bg-gray-900 text-white" : "bg-white text-gray-700 hover:bg-gray-50")}>Map</Link>
      </div>

      {view === "map" && (
        <Card className="mb-6 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <PriorityLegend />
            <span className="text-xs text-gray-500">
              {mapPins.length} pinned{unpinned ? ` · ${unpinned} without a location` : ""} · click a pin to open the work order
            </span>
          </div>
          {mapPins.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-500">No pinned work orders match these filters.</p>
          ) : (
            <PinMap pins={mapPins} heightClass="h-[560px]" />
          )}
        </Card>
      )}

      <Card className="overflow-x-auto p-0">
        {workOrders.length === 0 ? (
          <p className="p-6 text-sm text-gray-600">{filtered ? "No work orders match these filters." : "No open work orders."}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Work order</th>
                <th className="px-4 py-3">Property / unit</th>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Vendor</th>
                <th className="px-4 py-3">Deadline</th>
                <th className="px-4 py-3 text-right">NTE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {workOrders.map((w) => {
                const overdue = isOverdue(w);
                return (
                  <tr key={w.id} className={cn("align-top", overdue ? "bg-red-50 hover:bg-red-100/70" : "hover:bg-gray-50")} data-overdue={overdue ? "1" : "0"}>
                    <td className="px-4 py-3">
                      <Link href={`/work-orders/${w.id}`} className={cn(linkCls, "font-medium")}>{w.title}</Link>
                      {w.category && <div className="text-xs text-gray-500">{w.category}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/properties/${w.property.id}`} className="text-gray-700 hover:underline">{w.property.name}</Link>
                      {w.unit && <span className="text-gray-500"> · {w.unit.unitNumber}</span>}
                    </td>
                    <td className="px-4 py-3"><PriorityBadge priority={w.priority} /></td>
                    <td className="px-4 py-3"><StatusBadge status={w.status} /></td>
                    <td className="px-4 py-3">{w.vendor?.name ?? <span className="text-gray-400">Unassigned</span>}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {w.dueDate ? (
                        <div className="flex flex-col items-start gap-1">
                          <span className={cn(overdue && "font-medium text-red-700")}>{fmtDate(w.dueDate)}</span>
                          {overdue && <OverdueBadge due={w.dueDate} />}
                        </div>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">{w.nteAmount != null ? money(Number(w.nteAmount)) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
