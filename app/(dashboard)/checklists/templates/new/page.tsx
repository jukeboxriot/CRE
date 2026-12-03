import TemplateForm from "@/components/checklists/TemplateForm";
import { PageHeader } from "@/components/ui";
import { createTemplate } from "../../actions";

export default function NewTemplatePage() {
  return (
    <div>
      <PageHeader title="New checklist template" />
      <TemplateForm action={createTemplate} cancelHref="/checklists/templates" submitLabel="Create template" />
    </div>
  );
}
