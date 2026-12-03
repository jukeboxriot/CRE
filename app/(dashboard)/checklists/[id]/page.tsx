import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { loadPhotoViews } from "@/lib/photos/queries";
import { isFailed, isItemComplete, photoNeeded, progress, type ItemState } from "@/lib/checklists";
import ChecklistItemRow, { type ItemView } from "@/components/checklists/ChecklistItemRow";
import { ProgressBar, RunStatusBadge, TypeBadge } from "@/components/checklists/bits";
import { ActionButton, DeleteButton } from "@/components/form";
import { Card, PageHeader, linkCls } from "@/components/ui";
import { completeChecklist, deleteChecklist, reopenChecklist } from "../actions";

const dt = (d: Date) =>
  `${d.toLocaleString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} UTC`;
const n = (d: unknown) => (d === null || d === undefined ? null : Number(d));

export default async function ChecklistDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const org = await getOrganization();
  const c = await prisma.checklist.findFirst({
    where: { id, organizationId: org.id },
    include: {
      property: { select: { id: true, name: true } },
      unit: { select: { unitNumber: true, name: true } },
      workOrder: { select: { id: true, title: true } },
      template: { select: { id: true, name: true } },
      startedBy: { select: { name: true, email: true } },
      completedBy: { select: { name: true, email: true } },
      items: { orderBy: { order: "asc" }, include: { workOrder: { select: { id: true, title: true } }, _count: { select: { photos: true } } } },
    },
  });
  if (!c) notFound();
  const photos = await loadPhotoViews({ organizationId: org.id, checklistItemId: { in: c.items.map((i) => i.id) } });

  const states: ItemState[] = c.items.map((i) => ({
    itemType: i.itemType,
    requiresPhoto: i.requiresPhoto,
    status: i.status,
    textValue: i.textValue,
    numberValue: n(i.numberValue),
    numberMin: n(i.numberMin),
    numberMax: n(i.numberMax),
    photoCount: i._count.photos,
  }));
  const p = progress(states);
  const locked = !!c.completedAt;
  const views: ItemView[] = c.items.map((i, k) => ({
    id: i.id,
    order: i.order,
    description: i.description,
    itemType: i.itemType,
    requiresPhoto: i.requiresPhoto,
    status: i.status,
    textValue: i.textValue,
    numberValue: n(i.numberValue),
    numberUnit: i.numberUnit,
    numberMin: n(i.numberMin),
    numberMax: n(i.numberMax),
    notes: i.notes,
    workOrder: i.workOrder,
    failed: isFailed(states[k]),
    complete: isItemComplete(states[k]),
    photoNeeded: photoNeeded(states[k]),
  }));
  const openFindings = views.filter((v) => v.failed && !v.workOrder).length;
  const who = (u: { name: string | null; email: string } | null) => (u ? (u.name ?? u.email) : "—");

  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/checklists" className={linkCls}>← Checklists</Link></p>
      <PageHeader
        title={c.name}
        sub={
          <span className="flex flex-wrap items-center gap-3">
            <RunStatusBadge completedAt={c.completedAt} done={p.done} />
            <TypeBadge type={c.type} />
            {c.property && <Link href={`/properties/${c.property.id}`} className={linkCls}>{c.property.name}</Link>}
            {c.unit && <span className="text-gray-500">Suite {c.unit.unitNumber}{c.unit.name ? ` · ${c.unit.name}` : ""}</span>}
            {c.workOrder && <span>Work order: <Link href={`/work-orders/${c.workOrder.id}`} className={linkCls}>{c.workOrder.title}</Link></span>}
          </span>
        }
        actions={
          <>
            {locked ? (
              <ActionButton action={reopenChecklist.bind(null, id)} label="Reopen" tone="neutral" />
            ) : (
              <ActionButton action={completeChecklist.bind(null, id)} label="Complete checklist" tone="primary" />
            )}
            <DeleteButton action={deleteChecklist.bind(null, id)} confirmMessage={`Delete "${c.name}" and its photos?`} label="Delete" />
          </>
        }
      />

      <Card className="mb-6">
        <div className="flex flex-wrap items-center gap-x-10 gap-y-3 text-sm">
          <div>
            <div className="text-xs font-medium uppercase text-gray-500">Progress</div>
            <ProgressBar done={p.done} total={p.total} failed={p.failed} className="mt-1" />
          </div>
          <div data-testid="failed-count">
            <div className="text-xs font-medium uppercase text-gray-500">Failed items</div>
            <div className={p.failed ? "mt-1 font-semibold text-red-700" : "mt-1 text-gray-700"}>
              {p.failed}{p.failed > 0 && ` · ${openFindings} without a work order`}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium uppercase text-gray-500">Started</div>
            <div className="mt-1 text-gray-700">{dt(c.createdAt)} by {who(c.startedBy)}</div>
          </div>
          <div data-testid="completed-info">
            <div className="text-xs font-medium uppercase text-gray-500">Completed</div>
            <div className="mt-1 text-gray-700">{c.completedAt ? `${dt(c.completedAt)} by ${who(c.completedBy)}` : "—"}</div>
          </div>
          {c.template && (
            <div>
              <div className="text-xs font-medium uppercase text-gray-500">Template</div>
              <div className="mt-1 text-gray-700">{c.template.name}</div>
            </div>
          )}
        </div>
        {locked && <p className="mt-3 text-xs text-gray-500">This checklist is completed and locked. Reopen it to change answers or photos.</p>}
      </Card>

      <ol className="space-y-3" data-testid="items">
        {views.map((v, k) => (
          <ChecklistItemRow key={v.id} item={v} n={k + 1} locked={locked} photos={photos.filter((ph) => ph.checklistItemId === v.id)} />
        ))}
      </ol>
    </div>
  );
}
