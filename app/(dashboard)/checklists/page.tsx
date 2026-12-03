import { Card, PageHeader } from "@/components/ui";

export default function ChecklistsPage() {
  return (
    <div>
      <PageHeader title="Checklists" />
      <Card>
        <p className="font-medium text-gray-900">Coming soon</p>
        <p className="mt-1 text-sm text-gray-600">
          Move-out, move-in and inspection checklists with per-item photos are planned. The data model (Checklist and
          ChecklistItem) is already in place.
        </p>
      </Card>
    </div>
  );
}
