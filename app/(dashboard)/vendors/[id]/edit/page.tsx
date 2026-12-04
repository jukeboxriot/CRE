import { formatPhone } from "@/lib/sms/phone";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { dateInput } from "@/lib/format";
import VendorForm from "@/components/vendors/VendorForm";
import { PageHeader } from "@/components/ui";
import { updateVendor } from "../../actions";

export default async function EditVendorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const org = await getOrganization();
  const vendor = await prisma.vendor.findFirst({ where: { id, organizationId: org.id } });
  if (!vendor) notFound();
  return (
    <div>
      <PageHeader title={`Edit ${vendor.name}`} />
      <VendorForm
        action={updateVendor.bind(null, id)}
        cancelHref="/vendors"
        submitLabel="Save changes"
        defaults={{
          name: vendor.name,
          trades: vendor.specialties.join(", "),
          contactName: vendor.contactName,
          email: vendor.email,
          phone: formatPhone(vendor.phone),
          smsOptIn: vendor.smsOptIn,
          coiExpiry: dateInput(vendor.coiExpiry),
        }}
      />
    </div>
  );
}
