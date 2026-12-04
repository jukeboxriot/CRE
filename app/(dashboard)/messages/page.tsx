import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { loadConversations } from "@/lib/sms/queries";
import { smsConfig, twilioConfigProblems } from "@/lib/sms/config";
import { formatPhone } from "@/lib/sms/phone";
import { Badge, Card, PageHeader, linkCls } from "@/components/ui";
import { CheckboxField, Field, Form, SelectField, SubmitButton, TextAreaField } from "@/components/form";
import Thread from "@/components/sms/Thread";
import ConversationList from "@/components/sms/ConversationList";
import { cn } from "@/lib/utils";
import { archiveConversation, saveSenderAsContact, sendReply, simulateInbound, triageConversation } from "./actions";

const FILTERS = { inbox: "Inbox", unmatched: "Unmatched", vendors: "Vendors", archived: "Archived" } as const;
type Filter = keyof typeof FILTERS;

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ c?: string; f?: string; sim?: string }> }) {
  const sp = await searchParams;
  const f: Filter = (sp.f && sp.f in FILTERS ? sp.f : "inbox") as Filter;
  const org = await getOrganization();
  const cfg = smsConfig();
  const base = { organizationId: org.id };
  const where =
    f === "unmatched"
      ? { ...base, archivedAt: null, propertyId: null, vendorId: null, tenantContactId: null }
      : f === "vendors"
        ? { ...base, vendorId: { not: null } }
        : f === "archived"
          ? { ...base, archivedAt: { not: null } }
          : { ...base, archivedAt: null };
  const [convs, unmatchedCount, selectedConv] = await Promise.all([
    loadConversations(where),
    prisma.conversation.count({ where: { ...base, archivedAt: null, propertyId: null, vendorId: null, tenantContactId: null } }),
    sp.c ? loadConversations({ ...base, id: sp.c }, 1) : Promise.resolve([]),
  ]);
  const current = selectedConv[0] ?? convs[0];
  const needsTriage = current && !current.property && !current.vendor && !current.tenantContact;
  const [properties, leases] = needsTriage
    ? await Promise.all([
        prisma.property.findMany({ where: base, orderBy: { name: "asc" }, select: { id: true, name: true, units: { orderBy: { unitNumber: "asc" }, select: { id: true, unitNumber: true, leases: { select: { tenantName: true, endDate: true }, orderBy: { startDate: "desc" }, take: 1 } } } } }),
        prisma.lease.findMany({ where: { property: base, OR: [{ endDate: null }, { endDate: { gte: new Date() } }] }, orderBy: { tenantName: "asc" }, select: { id: true, tenantName: true, property: { select: { name: true } }, unit: { select: { unitNumber: true } } } }),
      ])
    : [[], []];
  const targets = properties.flatMap((p) => [
    { value: p.id, label: `${p.name} (whole property)` },
    ...p.units.map((u) => ({ value: `${p.id}|${u.id}`, label: `${p.name} · Suite ${u.unitNumber}${u.leases[0] ? ` · ${u.leases[0].tenantName}` : ""}` })),
  ]);
  const problems = twilioConfigProblems(cfg);
  const firstInbound = current?.messages.find((m) => m.direction === "INBOUND");

  return (
    <div>
      <PageHeader
        title="Messages"
        sub={
          <span className="flex flex-wrap items-center gap-2">
            Text conversations with vendors and tenants. Times in Eastern Time (Toronto).
            <Badge tone={cfg.driver === "twilio" ? "green" : "amber"}>{cfg.driver === "twilio" ? `Twilio · ${formatPhone(cfg.fromNumber) || cfg.messagingServiceSid}` : "Mock SMS: nothing is really sent"}</Badge>
          </span>
        }
      />
      {problems.length > 0 && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Twilio setup incomplete: {problems.join("; ")}.</div>
      )}
      <div className="mb-4 flex flex-wrap gap-2" data-testid="message-filters">
        {(Object.keys(FILTERS) as Filter[]).map((k) => (
          <Link key={k} href={`/messages?f=${k}`} className={cn("rounded-full border px-3 py-1 text-sm", f === k ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50")}>
            {FILTERS[k]}
            {k === "unmatched" && unmatchedCount > 0 && <span className="ml-1 font-semibold" data-testid="unmatched-count">({unmatchedCount})</span>}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-0 lg:col-span-1">
          <ConversationList items={convs} selectedId={current?.id} href={(id) => `/messages?f=${f}&c=${id}`} />
        </Card>
        <div className="space-y-6 lg:col-span-2">
          {current ? (
            <Thread c={current} reply={sendReply.bind(null, current.id)} archive={archiveConversation.bind(null, current.id, !current.archivedAt)} />
          ) : (
            <Card><p className="text-sm text-gray-500">Nothing here.</p></Card>
          )}

          {needsTriage && (
            <Card data-testid="triage">
              <h2 className="mb-1 text-lg font-semibold">Triage this text</h2>
              <p className="mb-4 text-sm text-gray-500">This number isn&apos;t a vendor or a tenant contact. File it under a property, turn it into a work order, or save the sender as a tenant contact.</p>
              <Form action={triageConversation.bind(null, current.id)} className="mb-6 max-w-2xl">
                <SelectField label="Property / suite" name="target" required placeholder="Choose…" options={targets} />
                <CheckboxField label="Create a work order from this text" name="createWorkOrder" defaultChecked />
                <Field label="Work order title" name="title" placeholder={firstInbound ? firstInbound.body.slice(0, 80) : ""} hint="Leave blank to use the first line of the text" />
                <div><SubmitButton pendingText="Saving…">File text</SubmitButton></div>
              </Form>
              <Form action={saveSenderAsContact.bind(null, current.id)} className="max-w-2xl border-t border-gray-100 pt-4">
                <h3 className="text-sm font-semibold text-gray-700">Save {formatPhone(current.phone)} as a tenant contact</h3>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <SelectField label="Tenant" name="leaseId" required placeholder="Choose a tenant…" options={leases.map((l) => ({ value: l.id, label: `${l.tenantName} · ${l.property.name}, Suite ${l.unit.unitNumber}` }))} />
                  <Field label="Name" name="name" required />
                </div>
                <CheckboxField label="They agreed to work order texts" name="smsOptIn" />
                <div><SubmitButton pendingText="Saving…">Save contact</SubmitButton></div>
              </Form>
            </Card>
          )}

          {cfg.simulateEnabled && (
            <Card data-testid="simulate">
              <h2 className="mb-1 text-lg font-semibold">Simulate an inbound text <Badge tone="amber">Dev only</Badge></h2>
              <p className="mb-4 text-sm text-gray-500">
                Pretend a phone texted {formatPhone(cfg.fromNumber)}. It runs the same code as the Twilio webhook: tenant contacts open work orders, replies join their thread, unknown numbers land in Unmatched, STOP / START / HELP are handled.
              </p>
              <Form action={simulateInbound} className="max-w-2xl">
                <Field label="From" name="from" required placeholder="(512) 555-0188" />
                <TextAreaField label="Text" name="body" rows={2} mono={false} />
                <div><SubmitButton pendingText="Sending…">Simulate text</SubmitButton></div>
              </Form>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
