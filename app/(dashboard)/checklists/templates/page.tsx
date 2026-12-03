import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { ITEM_TYPE_LABEL } from "@/lib/checklists";
import { TypeBadge } from "@/components/checklists/bits";
import { ActionButton, DeleteButton } from "@/components/form";
import { Badge, Card, PageHeader, btnPrimary, btnSecondary, linkCls } from "@/components/ui";
import { deleteTemplate, setTemplateActive } from "../actions";

export default async function TemplatesPage() {
  const org = await getOrganization();
  const templates = await prisma.checklistTemplate.findMany({
    where: { organizationId: org.id },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    include: { items: { orderBy: { order: "asc" }, select: { itemType: true, requiresPhoto: true } }, _count: { select: { checklists: true } } },
  });
  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/checklists" className={linkCls}>← Checklists</Link></p>
      <PageHeader
        title="Checklist templates"
        sub="Reusable inspection and maintenance checklists. Editing a template doesn't change runs already started."
        actions={<Link href="/checklists/templates/new" className={btnPrimary} data-testid="new-template">New template</Link>}
      />
      {templates.length === 0 ? (
        <Card><p className="text-sm text-gray-600">No templates yet.</p></Card>
      ) : (
        <div className="space-y-3" data-testid="templates">
          {templates.map((t) => {
            const counts = Object.entries(
              t.items.reduce<Record<string, number>>((m, i) => ((m[i.itemType] = (m[i.itemType] ?? 0) + 1), m), {}),
            ).map(([k, v]) => `${v} ${ITEM_TYPE_LABEL[k as keyof typeof ITEM_TYPE_LABEL].toLowerCase()}`);
            return (
              <Card key={t.id} className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold">{t.name}</h2>
                    <TypeBadge type={t.type} />
                    {!t.active && <Badge tone="amber">Inactive</Badge>}
                  </div>
                  {t.description && <p className="mt-1 text-sm text-gray-600">{t.description}</p>}
                  <p className="mt-1 text-xs text-gray-500">
                    {t.items.length} items ({counts.join(", ")}) · {t.items.filter((i) => i.requiresPhoto).length} need photos · used in {t._count.checklists} run{t._count.checklists === 1 ? "" : "s"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  {t.active && <Link href={`/checklists/new?templateId=${t.id}`} className={btnSecondary}>Start</Link>}
                  <Link href={`/checklists/templates/${t.id}/edit`} className={linkCls}>Edit</Link>
                  <ActionButton small action={setTemplateActive.bind(null, t.id, !t.active)} label={t.active ? "Deactivate" : "Activate"} />
                  <DeleteButton action={deleteTemplate.bind(null, t.id)} confirmMessage={`Delete template "${t.name}"? Runs already started keep their items.`} />
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
