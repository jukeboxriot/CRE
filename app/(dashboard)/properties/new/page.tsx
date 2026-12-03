import PropertyForm from "@/components/properties/PropertyForm";
import { PageHeader } from "@/components/ui";
import { createProperty } from "../actions";

export default function NewPropertyPage() {
  return (
    <div>
      <PageHeader title="Add property" />
      <PropertyForm action={createProperty} cancelHref="/properties" submitLabel="Create property" />
    </div>
  );
}
