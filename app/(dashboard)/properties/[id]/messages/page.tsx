import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { leaseState } from "@/lib/calc";
import { loadConversations } from "@/lib/sms/queries";
import { formatPhone, isE164 } from "@/lib/sms/phone";
import { Card, PageHeader, linkCls } from "@/components/ui";
import { Form, SelectField, SubmitButton, TextAreaField } from "@/components/form";
import Thread from "@/components/sms/Thread";
import ConversationList from "@/components/sms/ConversationList";
import { archiveConversation, sendReply, startPropertyText } from "../../../messages/actions";

export default async function PropertyMessagesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ c?: string }> }) {
  const { id } = await params;
  const { c: selected } = await searchParams;
  const org = await getOrganization();
  const property = await prisma.property.findFirst({ where: { id, organizationId: org.id }, select: { id: true, name: true } });
  if (!property) notFound();
  const [convs, leases] = await Promise.all([
    loadConversations({ organizationId: org.id, propertyId: id }),
    prisma.lease.findMany({
      where: { propertyId: id },
      orderBy: { unit: { unitNumber: "asc" } },
      select: { startDate: true, endDate: true, tenantName: true, unit: { select: { unitNumber: true } }, contacts: { orderBy: { name: "asc" } } },
    }),
  ]);
  const current = convs.find((c) => c.id === selected) ?? convs[0];
  const contacts = leases
    .filter((l) => leaseState(l) === "active")
    .flatMap((l) => l.contacts.filter((c) => c.smsOptIn && isE164(c.phone)).map((c) => ({ value: c.id, label: `${c.name} · ${l.tenantName} (Suite ${l.unit.unitNumber}) · ${formatPhone(c.phone)}` })));
  const woThreads = convs.filter((c) => c.workOrderId).length;

  return (
    <div>
      <p className="mb-2 text-sm"><Link href={`/properties/${id}`} className={linkCls}>← {property.name}</Link></p>
      <PageHeader
        title={`Messages · ${property.name}`}
        sub={`${convs.length} conversation${convs.length === 1 ? "" : "s"}: ${woThreads} about work orders, ${convs.length - woThreads} general. Times in Eastern Time (Toronto).`}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-0 lg:col-span-1">
          <ConversationList items={convs} selectedId={current?.id} href={(cid) => `/properties/${id}/messages?c=${cid}`} />
        </Card>
        <div className="space-y-6 lg:col-span-2" data-testid="property-thread">
          {current ? (
            <Thread c={current} reply={sendReply.bind(null, current.id)} archive={archiveConversation.bind(null, current.id, !current.archivedAt)} />
          ) : (
            <Card><p className="text-sm text-gray-500">No texts for this property yet.</p></Card>
          )}
          <Card>
            <h2 className="mb-2 text-lg font-semibold">Text a tenant</h2>
            {contacts.length ? (
              <Form action={startPropertyText.bind(null, id)} className="max-w-2xl">
                <SelectField label="To" name="contactId" required placeholder="Choose a tenant contact…" options={contacts} />
                <TextAreaField label="Message" name="body" rows={2} mono={false} />
                <div><SubmitButton pendingText="Sending…">Send text</SubmitButton></div>
              </Form>
            ) : (
              <p className="text-sm text-gray-500">No tenant contacts with SMS opt-in. Add contacts on a lease page.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
