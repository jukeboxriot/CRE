import VendorForm from "@/components/vendors/VendorForm";
import { PageHeader } from "@/components/ui";
import { createVendor } from "../actions";

export default function NewVendorPage() {
  return (
    <div>
      <PageHeader title="Add vendor" />
      <VendorForm action={createVendor} cancelHref="/vendors" submitLabel="Create vendor" />
    </div>
  );
}
