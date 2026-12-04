import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { leaseState } from "@/lib/calc";
import { computeLeaseCharges, propertyContext } from "@/lib/charges";
import { readCriticalDates } from "@/lib/critical-dates";
import { fmtDate, money, num, titleCase } from "@/lib/format";
import { Badge, Card, PageHeader, Stat, btnPrimary, linkCls } from "@/components/ui";
import { ActionButton, CheckboxField, DeleteButton, Field, Form, SubmitButton } from "@/components/form";
import { formatPhone } from "@/lib/sms/phone";
import { addTenantContact, deleteTenantContact, setTenantContactOptIn } from "../../../../../contact-actions";
import { ChargeBreakdown } from "@/components/properties/ChargeBreakdown";
import { deleteLease } from "../../../../../actions";
import { saveRecoveryTerms } from "@/app/(dashboard)/accounting/actions";
import { RecoveryTermsForm } from "@/components/accounting/RecoveryTermsForm";

const tone = { active: "green", upcoming: "blue", expired: "gray" } as const;

export default async function LeaseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; unitId: string; leaseId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id, unitId, leaseId } = await params;
  const sp = await searchParams;
  const org = await getOrganization();
  const lease = await prisma.lease.findFirst({
    where: { id: leaseId, unitId, unit: { propertyId: id, property: { organizationId: org.id } } },
    include: { unit: { include: { property: { include: { units: { select: { sqFt: true } } } } } }, contacts: { orderBy: { createdAt: "asc" } }, recoveryTerms: true },
  });
  if (!lease) notFound();
  const { unit } = lease;
  const ctx = propertyContext(unit.property);
  const charges = computeLeaseCharges(lease, unit.sqFt, ctx);
  const state = leaseState(lease);
  const cds = readCriticalDates(lease.criticalDates);
  const sqFt = unit.sqFt != null ? Number(unit.sqFt) : 0;
  const optedOut = new Set(
    (await prisma.smsOptOut.findMany({ where: { organizationId: org.id, phone: { in: lease.contacts.map((c) => c.phone).filter((p): p is string => !!p) } }, select: { phone: true } })).map((o) => o.phone),
  );

  return (
    <div>
      <p className="mb-2 text-sm"><Link href={`/properties/${id}`} className={linkCls}>← {unit.property.name}</Link></p>
      <PageHeader
        title={lease.tenantName}
        sub={
          <>
            Suite {unit.unitNumber}{unit.name ? ` · ${unit.name}` : ""}{sqFt ? ` · ${num(sqFt)} sq ft` : ""}{" "}
            <Badge tone={tone[state]}>{titleCase(state)}</Badge> <Badge>{lease.leaseType === "NNN" ? "NNN" : titleCase(lease.leaseType)}</Badge>
            {lease.percentageRent && <> <Badge tone="amber">% rent</Badge></>}
          </>
        }
        actions={
          <>
            <Link href={`/properties/${id}/units/${unitId}/leases/${leaseId}/edit`} className={btnPrimary}>Edit lease</Link>
            <DeleteButton action={deleteLease.bind(null, id, unitId, leaseId)} confirmMessage={`Delete the lease for ${lease.tenantName}?`} label="Delete lease" />
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Term" value={<span className="text-lg">{fmtDate(lease.startDate)} – {lease.endDate ? fmtDate(lease.endDate) : "open-ended"}</span>} />
        <Stat label="Pro rata share" value={`${(charges.share.ratio * 100).toFixed(2)}%`} sub={charges.share.source === "override" ? "Manual override" : charges.share.source === "sqft" ? "Unit sq ft ÷ GLA" : "Unknown"} />
        <Stat label="Gross / month" value={money(charges.grossMonthly)} sub={`${money(charges.grossMonthly * 12)} / year`} />
        <Stat label="Recoveries / month" value={money(charges.recoveriesMonthly)} sub={charges.capLossMonthly > 0 ? `Caps cost landlord ${money(charges.capLossMonthly)}/mo` : "No cap impact"} />
      </div>
      {lease.securityDeposit != null && <p className="mt-3 text-sm text-gray-600">Security deposit held: <strong>{money(Number(lease.securityDeposit))}</strong> · <Link href={`/accounting/receivables?leaseId=${lease.id}`} className={linkCls}>Tenant ledger</Link></p>}

      <Card className="mt-6" data-testid="tenant-contacts">
        <h2 className="mb-1 text-lg font-semibold">Tenant contacts</h2>
        <p className="mb-4 text-sm text-gray-500">
          Contacts with SMS opt-in get work order status texts for this suite and can text in maintenance requests. Texting STOP turns texts off for that number.
        </p>
        {lease.contacts.length === 0 ? (
          <p className="mb-4 text-sm text-gray-500">No contacts yet.</p>
        ) : (
          <table className="mb-4 w-full text-sm">
            <thead className="text-left text-xs uppercase text-gray-500">
              <tr><th className="pb-2">Name</th><th className="pb-2">Role</th><th className="pb-2">Mobile</th><th className="pb-2">Email</th><th className="pb-2">Texts</th><th className="pb-2" /></tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {lease.contacts.map((c) => (
                <tr key={c.id} className="align-top" data-testid="tenant-contact">
                  <td className="py-2 font-medium">{c.name}</td>
                  <td className="py-2 text-gray-600">{c.role ?? "—"}</td>
                  <td className="py-2 text-gray-600">{c.phone ? formatPhone(c.phone) : "—"}</td>
                  <td className="py-2 text-gray-600">{c.email ?? "—"}</td>
                  <td className="py-2">
                    {c.phone && optedOut.has(c.phone) ? <Badge tone="red">Opted out (STOP)</Badge> : c.smsOptIn ? <Badge tone="green">On</Badge> : <Badge>Off</Badge>}
                  </td>
                  <td className="py-2 text-right">
                    <div className="flex items-start justify-end gap-3">
                      {c.phone && <ActionButton small label={c.smsOptIn ? "Turn texts off" : "Turn texts on"} action={setTenantContactOptIn.bind(null, id, unitId, leaseId, c.id, !c.smsOptIn)} />}
                      <DeleteButton action={deleteTenantContact.bind(null, id, unitId, leaseId, c.id)} confirmMessage={`Remove ${c.name}? Their text history stays on the property.`} label="Remove" />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Form action={addTenantContact.bind(null, id, unitId, leaseId)} className="max-w-3xl border-t border-gray-100 pt-4">
          <h3 className="text-sm font-semibold text-gray-700">Add a contact</h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label="Name" name="name" required />
            <Field label="Role" name="role" placeholder="Store manager" />
            <Field label="Mobile phone" name="phone" placeholder="(512) 555-0188" />
            <Field label="Email" name="email" />
          </div>
          <CheckboxField label="They agreed to receive work order texts" name="smsOptIn" />
          <div><SubmitButton pendingText="Adding…">Add contact</SubmitButton></div>
        </Form>
      </Card>

      <Card className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">Monthly charge breakdown</h2>
        <ChargeBreakdown charges={charges} ctx={ctx} unitSqFt={sqFt} />
      </Card>

      <Card className="mt-6" data-testid="recovery-terms">
        <h2 className="mb-1 text-lg font-semibold">Recovery terms (CAM reconciliation)</h2>
        <p className="mb-4 text-sm text-gray-500">
          How this lease trues up operating expenses at year end. Pro rata charges above are reconciled; fixed ones are not.
          {sp.terms === "saved" && <span className="ml-2 font-medium text-green-700">Saved.</span>}
        </p>
        <RecoveryTermsForm
          action={saveRecoveryTerms.bind(null, id, unitId, leaseId)}
          d={
            lease.recoveryTerms
              ? {
                  ...lease.recoveryTerms,
                  grossUpPct: lease.recoveryTerms.grossUpPct?.toString() ?? null,
                  adminFeePct: lease.recoveryTerms.adminFeePct?.toString() ?? null,
                  capPct: lease.recoveryTerms.capPct?.toString() ?? null,
                }
              : undefined
          }
        />
      </Card>

      {(cds.length > 0 || lease.notes) && (
        <Card className="mt-6">
          {cds.length > 0 && (
            <>
              <h2 className="mb-2 text-lg font-semibold">Critical dates</h2>
              <ul className="mb-4 space-y-1 text-sm">
                {cds.map((d, i) => (
                  <li key={i}><span className="text-gray-500">{fmtDate(new Date(`${d.date}T00:00:00Z`))}</span> — {d.label}</li>
                ))}
              </ul>
            </>
          )}
          {lease.notes && (
            <>
              <h2 className="mb-1 text-lg font-semibold">Notes</h2>
              <p className="text-sm text-gray-700">{lease.notes}</p>
            </>
          )}
        </Card>
      )}
    </div>
  );
}
