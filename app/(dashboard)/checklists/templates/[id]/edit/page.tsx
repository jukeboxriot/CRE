import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import TemplateForm from "@/components/checklists/TemplateForm";
import { PageHeader } from "@/components/ui";
import { updateTemplate } from "../../../actions";

export default async function EditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const org = await getOrganization();
  const t = await prisma.checklistTemplate.findFirst({ where: { id, organizationId: org.id }, include: { items: { orderBy: { order: "asc" } } } });
  if (!t) notFound();
  return (
    <div>
      <PageHeader title="Edit template" sub={t.name} />
      <TemplateForm
        action={updateTemplate.bind(null, id)}
        cancelHref="/checklists/templates"
        submitLabel="Save template"
        defaults={{
          name: t.name,
          description: t.description,
          type: t.type,
          items: t.items.map((i) => ({
            description: i.description,
            itemType: i.itemType,
            requiresPhoto: i.requiresPhoto,
            numberUnit: i.numberUnit ?? "",
            numberMin: i.numberMin === null ? "" : String(Number(i.numberMin)),
            numberMax: i.numberMax === null ? "" : String(Number(i.numberMax)),
          })),
        }}
      />
    </div>
  );
}
