import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { runItemsInclude, runProgress } from "@/lib/checklist-queries";
import { CHECKLIST_TYPES, CHECKLIST_TYPE_LABEL, type ChecklistKind } from "@/lib/checklists";
import { ProgressBar, RunStatusBadge, TypeBadge } from "@/components/checklists/bits";
import { Badge, Card, PageHeader, btnPrimary, btnSecondary, linkCls } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

type SP = { status?: string; property?: string; type?: string; q?: string };
const sel = "rounded-md border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

export default async function ChecklistsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const org = await getOrganization();
  const q = sp.q?.trim() ?? "";
  const where: Prisma.ChecklistWhereInput = { organizationId: org.id };
  if (sp.status === "completed") where.completedAt = { not: null };
  else if (sp.status === "open") where.completedAt = null;
  if (sp.property) where.propertyId = sp.property;
  if ((CHECKLIST_TYPES as readonly string[]).includes(sp.type ?? "")) where.type = sp.type as ChecklistKind;
  if (q) where.OR = [{ name: { contains: q, mode: "insensitive" } }, { property: { name: { contains: q, mode: "insensitive" } } }];

  const [runs, properties, templateCount] = await Promise.all([
    prisma.checklist.findMany({
      where,
      orderBy: [{ completedAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }],
      include: { ...runItemsInclude, property: { select: { id: true, name: true } }, unit: { select: { unitNumber: true } }, workOrder: { select: { id: true } } },
    }),
    prisma.property.findMany({ where: { organizationId: org.id }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.checklistTemplate.count({ where: { organizationId: org.id, active: true } }),
  ]);
  const filtered = !!(sp.status || sp.property || sp.type || q);

  return (
    <div>
      <PageHeader
        title="Checklists"
        sub={`${runs.length} run${runs.length === 1 ? "" : "s"} · ${templateCount} active template${templateCount === 1 ? "" : "s"}`}
        actions={
          <>
            <Link href="/checklists/templates" className={btnSecondary}>Templates</Link>
            <Link href="/checklists/new" className={btnPrimary} data-testid="start-checklist">Start checklist</Link>
          </>
        }
      />

      <form action="/checklists" className="mb-4 flex flex-wrap items-center gap-2" data-testid="checklist-filters">
        <input type="search" name="q" defaultValue={q} placeholder="Search name or property…" className={cn(sel, "w-64")} />
        <select name="status" defaultValue={sp.status ?? ""} className={sel} aria-label="Status">
          <option value="">All runs</option>
          <option value="open">In progress</option>
          <option value="completed">Completed</option>
        </select>
        <select name="type" defaultValue={sp.type ?? ""} className={sel} aria-label="Type">
          <option value="">Any type</option>
          {CHECKLIST_TYPES.map((t) => (
            <option key={t} value={t}>{CHECKLIST_TYPE_LABEL[t]}</option>
          ))}
        </select>
        <select name="property" defaultValue={sp.property ?? ""} className={sel} aria-label="Property">
          <option value="">All properties</option>
          {properties.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <button type="submit" className={btnSecondary}>Apply</button>
        {filtered && <Link href="/checklists" className="text-sm text-gray-600 hover:text-gray-900">Reset</Link>}
      </form>

      <Card className="overflow-x-auto p-0">
        {runs.length === 0 ? (
          <p className="p-6 text-sm text-gray-600">
            {filtered ? "No checklists match these filters." : <>No checklists yet. <Link href="/checklists/new" className={linkCls}>Start one</Link> from a template.</>}
          </p>
        ) : (
          <table className="w-full text-sm" data-testid="checklist-table">
            <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Checklist</th>
                <th className="px-4 py-3">Property / unit</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Progress</th>
                <th className="px-4 py-3">Failed</th>
                <th className="px-4 py-3">Started</th>
                <th className="px-4 py-3">Completed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {runs.map((r) => {
                const p = runProgress(r.items);
                return (
                  <tr key={r.id} className="align-top hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <Link href={`/checklists/${r.id}`} className={cn(linkCls, "font-medium")}>{r.name}</Link>
                      <div className="mt-1"><TypeBadge type={r.type} /></div>
                    </td>
                    <td className="px-4 py-3">
                      {r.property && <Link href={`/properties/${r.property.id}`} className="text-gray-700 hover:underline">{r.property.name}</Link>}
                      {r.unit && <span className="text-gray-500"> · Suite {r.unit.unitNumber}</span>}
                    </td>
                    <td className="px-4 py-3"><RunStatusBadge completedAt={r.completedAt} done={p.done} /></td>
                    <td className="px-4 py-3"><ProgressBar done={p.done} total={p.total} failed={p.failed} /></td>
                    <td className="px-4 py-3">{p.failed ? <Badge tone="red">{p.failed}</Badge> : <span className="text-gray-400">—</span>}</td>
                    <td className="whitespace-nowrap px-4 py-3">{fmtDate(r.createdAt)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{r.completedAt ? fmtDate(r.completedAt) : <span className="text-gray-400">—</span>}</td>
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
