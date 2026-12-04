import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { getWorkOrderPin } from "@/lib/location";
import { fmtDate, money } from "@/lib/format";
import {
  PRIORITY_COLOR,
  PRIORITY_LABEL,
  STATUS_LABEL,
  TRANSITIONS,
  isOpenStatus,
  isOverdue,
  type WoPriority,
  type WoStatus,
} from "@/lib/work-orders";
import PhotoSection from "@/components/photos/PhotoSection";
import ExistingPhotoPicker from "@/components/photos/ExistingPhotoPicker";
import { loadPhotoViews } from "@/lib/photos/queries";
import { Map as PinMap } from "@/components/maps/Map";
import { OverdueBadge, PriorityBadge, StatusBadge } from "@/components/work-orders/badges";
import { ActionButton, CheckboxField, DeleteButton, Field, Form, SelectField, SubmitButton, TextAreaField } from "@/components/form";
import { Badge, Card, PageHeader, btnPrimary, linkCls } from "@/components/ui";
import { acceptBid, addBid, addNote, changeStatus, deleteWorkOrder, rejectBid } from "../actions";
import { cn } from "@/lib/utils";
import Thread from "@/components/sms/Thread";
import { loadConversations } from "@/lib/sms/queries";
import { formatPhone, isE164 } from "@/lib/sms/phone";
import { leaseState } from "@/lib/calc";
import { archiveConversation, sendReply, startWorkOrderText } from "../../messages/actions";
import { postWorkOrderCost } from "../../accounting/actions";
import { CATEGORY, GL_CATEGORIES } from "@/lib/accounting/categories";
import { fmtCents } from "@/lib/accounting/money";
import { todayIso } from "@/lib/accounting/dates";

const fmtDateTime = (d: Date) =>
  `${d.toLocaleString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} UTC`;

const PATH: WoStatus[] = ["DRAFT", "OPEN", "BID_REQUESTED", "PENDING_VENDOR", "IN_PROGRESS", "COMPLETED"];
const bidTone = { requested: "gray", submitted: "blue", accepted: "green", rejected: "red" } as const;
const eventLabel: Record<string, string> = {
  CREATED: "Created",
  UPDATED: "Edited",
  STATUS_CHANGE: "Status",
  NOTE: "Note",
  BID_ADDED: "Bid",
  BID_ACCEPTED: "Bid accepted",
  BID_REJECTED: "Bid rejected",
};

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-gray-900">{children}</dd>
    </div>
  );
}

export default async function WorkOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const org = await getOrganization();
  const wo = await prisma.workOrder.findFirst({
    where: { id, organizationId: org.id },
    include: {
      property: { select: { id: true, name: true, address: true, city: true, state: true } },
      unit: { select: { unitNumber: true, name: true } },
      hvacUnit: { select: { id: true, tag: true, subtype: true } },
      vendor: { select: { id: true, name: true, phone: true, email: true, smsOptIn: true } },
      reportedBy: { select: { id: true, name: true, phone: true } },
      assignedTo: { select: { name: true, email: true } },
      createdBy: { select: { name: true, email: true } },
      bids: { orderBy: { createdAt: "asc" }, include: { vendor: { select: { name: true } } } },
      expenses: { orderBy: { date: "asc" } },
      events: { orderBy: { createdAt: "desc" }, include: { createdBy: { select: { name: true, email: true } } } },
    },
  });
  if (!wo) notFound();
  const [pin, vendors] = await Promise.all([
    getWorkOrderPin(id),
    prisma.vendor.findMany({ where: { organizationId: org.id }, orderBy: { name: "asc" }, select: { id: true, name: true, specialties: true } }),
  ]);

  const [linkedRuns, sourceItems] = await Promise.all([
    prisma.checklist.findMany({ where: { workOrderId: id }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, completedAt: true } }),
    prisma.checklistItem.findMany({ where: { workOrderId: id }, select: { description: true, checklist: { select: { id: true, name: true } } } }),
  ]);
  // Photos that could be linked: this property's (and its units') photos that no work order owns and this one doesn't already show.
  const pickable = await loadPhotoViews(
    { organizationId: org.id, propertyId: wo.propertyId, workOrderId: null, workOrderLinks: { none: { workOrderId: id } } },
    { take: 200, newestFirst: true },
  );
  const [ownedPhotos, linkedPhotos] = await Promise.all([prisma.photo.count({ where: { workOrderId: id } }), prisma.workOrderPhoto.count({ where: { workOrderId: id } })]);
  const photoNote = [
    ownedPhotos ? `${ownedPhotos} photo${ownedPhotos === 1 ? "" : "s"} uploaded to this work order will be deleted (unless another work order links ${ownedPhotos === 1 ? "it" : "them"})` : "",
    linkedPhotos ? `${linkedPhotos} linked photo${linkedPhotos === 1 ? " is" : "s are"} NOT deleted: ${linkedPhotos === 1 ? "it stays" : "they stay"} on the property, unit or checklist they came from` : "",
  ].filter(Boolean).join("; ");
  // Text messages: this work order's threads, and who can be texted from here.
  const [threads, leases] = await Promise.all([
    loadConversations({ organizationId: org.id, workOrderId: id }),
    prisma.lease.findMany({
      where: { propertyId: wo.propertyId },
      select: { startDate: true, endDate: true, tenantName: true, unitId: true, unit: { select: { unitNumber: true } }, contacts: { orderBy: { name: "asc" } } },
    }),
  ]);
  const vendorTextable = !!wo.vendor && wo.vendor.smsOptIn && isE164(wo.vendor.phone);
  const contactOptions = leases
    .filter((l) => leaseState(l) === "active")
    .sort((a, b) => Number(b.unitId === wo.unitId) - Number(a.unitId === wo.unitId))
    .flatMap((l) =>
      l.contacts
        .filter((c) => isE164(c.phone) && (c.smsOptIn || c.id === wo.reportedByContactId))
        .map((c) => ({ value: `contact:${c.id}`, label: `${c.name} · ${l.tenantName} (Suite ${l.unit.unitNumber}) · ${formatPhone(c.phone)}` })),
    );
  const recipientOptions = [
    ...(vendorTextable ? [{ value: `vendor:${wo.vendor!.id}`, label: `${wo.vendor!.name} (vendor) · ${formatPhone(wo.vendor!.phone)}` }] : []),
    ...contactOptions,
  ];
  const overdue = isOverdue(wo);
  const open = isOpenStatus(wo.status);
  const enteredAt = new Map<WoStatus, Date>();
  for (const e of [...wo.events].reverse()) if (e.toStatus) enteredAt.set(e.toStatus, e.createdAt);
  const next = TRANSITIONS[wo.status];
  const forward = next.find((s) => PATH.indexOf(s) > PATH.indexOf(wo.status));
  const hasAccepted = wo.bids.some((b) => b.status === "accepted");

  return (
    <div>
      <p className="mb-2 text-sm"><Link href="/work-orders" className={linkCls}>← Work orders</Link></p>
      <PageHeader
        title={wo.title}
        sub={
          <span className="flex flex-wrap items-center gap-3">
            <StatusBadge status={wo.status} />
            <PriorityBadge priority={wo.priority} />
            {overdue && wo.dueDate && <OverdueBadge due={wo.dueDate} />}
            <span>
              <Link href={`/properties/${wo.property.id}`} className={linkCls}>{wo.property.name}</Link>
              {wo.unit && <span className="text-gray-500"> · Suite {wo.unit.unitNumber}{wo.unit.name ? ` (${wo.unit.name})` : ""}</span>}
            </span>
            {wo.source === "sms" && (
              <span data-testid="wo-texted-in"><Badge tone="blue">Texted in{wo.reportedBy ? ` by ${wo.reportedBy.name}` : ""}</Badge></span>
            )}
            {wo.hvacUnit && (
              <Link href={`/properties/${wo.property.id}/hvac/${wo.hvacUnit.id}`} className={linkCls} data-testid="wo-hvac-link">HVAC unit {wo.hvacUnit.tag}</Link>
            )}
          </span>
        }
        actions={
          <>
            <Link href={`/checklists/new?propertyId=${wo.property.id}&workOrderId=${id}`} className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">Run checklist</Link>
            <Link href={`/work-orders/${id}/edit`} className={btnPrimary}>Edit</Link>
            <DeleteButton action={deleteWorkOrder.bind(null, id)} confirmMessage={`Delete work order "${wo.title}", its bids and activity?${photoNote ? `\n\nPhotos: ${photoNote}.` : ""}`} label="Delete" />
          </>
        }
      />

      {/* Workflow */}
      <Card className="mb-6">
        <h2 className="mb-3 text-lg font-semibold">Status workflow</h2>
        <ol className="mb-4 flex flex-wrap gap-2" data-testid="workflow">
          {PATH.map((s) => {
            const current = s === wo.status;
            const at = enteredAt.get(s);
            return (
              <li key={s} className={cn("min-w-28 rounded-md border px-3 py-2 text-xs", current ? "border-gray-900 bg-gray-900 text-white" : at ? "border-green-200 bg-green-50 text-green-900" : "border-gray-200 bg-gray-50 text-gray-500")}>
                <div className="font-semibold">{STATUS_LABEL[s]}</div>
                <div className={cn("mt-0.5", current ? "text-gray-300" : "text-gray-500")}>{at ? fmtDateTime(at) : "—"}</div>
              </li>
            );
          })}
          {wo.status === "CANCELLED" && (
            <li className="min-w-28 rounded-md border border-gray-900 bg-gray-900 px-3 py-2 text-xs text-white">
              <div className="font-semibold">Cancelled</div>
              <div className="mt-0.5 text-gray-300">{enteredAt.get("CANCELLED") ? fmtDateTime(enteredAt.get("CANCELLED")!) : "—"}</div>
            </li>
          )}
        </ol>
        <div className="flex flex-wrap items-start gap-2">
          <span className="self-center text-sm text-gray-500">Move to:</span>
          {next.map((s) => (
            <ActionButton
              key={s}
              action={changeStatus.bind(null, id, s)}
              label={wo.status === "COMPLETED" || (wo.status === "CANCELLED") ? `Reopen → ${STATUS_LABEL[s]}` : STATUS_LABEL[s]}
              tone={s === "CANCELLED" ? "danger" : s === forward ? "primary" : "neutral"}
              confirmMessage={s === "CANCELLED" ? "Cancel this work order?" : undefined}
            />
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-2">
          <h2 className="mb-4 text-lg font-semibold">Details</h2>
          {wo.description && <p className="mb-4 whitespace-pre-line text-sm text-gray-700">{wo.description}</p>}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
            <Detail label="Category">{wo.category ?? "—"}</Detail>
            <Detail label="Priority"><PriorityBadge priority={wo.priority} /></Detail>
            <Detail label="Vendor">
              {wo.vendor ? (
                <>
                  <div>{wo.vendor.name}</div>
                  <div className="text-xs text-gray-500">{[formatPhone(wo.vendor.phone), wo.vendor.email].filter(Boolean).join(" · ")}</div>
                  <div className="text-xs text-gray-500">{vendorTextable ? "Gets texts about this work order" : "Texts off (no mobile number or no SMS opt-in)"}</div>
                </>
              ) : "Unassigned"}
            </Detail>
            <Detail label="Assigned to">{wo.assignedTo ? wo.assignedTo.name ?? wo.assignedTo.email : "—"}</Detail>
            <Detail label="NTE amount">{wo.nteAmount != null ? money(Number(wo.nteAmount)) : "—"}</Detail>
            <Detail label="Deadline">
              {wo.dueDate ? <span className={cn(overdue && "font-medium text-red-700")}>{fmtDate(wo.dueDate)}</span> : "—"}
            </Detail>
            <Detail label="Scheduled">{wo.scheduledDate ? fmtDate(wo.scheduledDate) : "—"}</Detail>
            <Detail label="Vendor response by">{wo.vendorResponseDeadline ? fmtDate(wo.vendorResponseDeadline) : "—"}</Detail>
            <Detail label="Created">{fmtDateTime(wo.createdAt)}{wo.createdBy ? ` by ${wo.createdBy.name ?? wo.createdBy.email}` : ""}</Detail>
            <Detail label="Last updated">{fmtDateTime(wo.updatedAt)}</Detail>
          </dl>
        </Card>

        <Card className="xl:col-span-3">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Location</h2>
            {pin && (
              <a href={`https://www.google.com/maps?q=${pin.lat},${pin.lng}`} target="_blank" rel="noreferrer" className={cn(linkCls, "text-sm")}>
                Open in Google Maps ↗
              </a>
            )}
          </div>
          {wo.locationDescription && <p className="mb-3 text-sm text-gray-700">{wo.locationDescription}</p>}
          {pin ? (
            <>
              <PinMap
                pins={[{ id: wo.id, lat: pin.lat, lng: pin.lng, color: PRIORITY_COLOR[wo.priority as WoPriority], title: wo.title }]}
                zoom={18}
                heightClass="h-80"
              />
              <p className="mt-2 text-xs text-gray-500" data-testid="pin-coords">
                Pin: {pin.lat.toFixed(6)}, {pin.lng.toFixed(6)}
              </p>
            </>
          ) : (
            <p className="text-sm text-gray-600">
              No location pinned. <Link href={`/work-orders/${id}/edit`} className={linkCls}>Drop a pin on the map</Link>.
            </p>
          )}
        </Card>
      </div>

      {(linkedRuns.length > 0 || sourceItems.length > 0) && (
        <Card className="mt-6" >
          <h2 className="mb-2 text-lg font-semibold">Checklists</h2>
          <ul className="space-y-1 text-sm" data-testid="wo-checklists">
            {sourceItems.map((s, k) => (
              <li key={`s${k}`}>Raised from <Link href={`/checklists/${s.checklist.id}`} className={linkCls}>{s.checklist.name}</Link> — {s.description}</li>
            ))}
            {linkedRuns.map((r) => (
              <li key={r.id}><Link href={`/checklists/${r.id}`} className={linkCls}>{r.name}</Link> <span className="text-gray-500">({r.completedAt ? "completed" : "in progress"})</span></li>
            ))}
          </ul>
        </Card>
      )}

      <PhotoSection
        title="Photos"
        where={{ organizationId: org.id }}
        workOrderId={id}
        extra={<ExistingPhotoPicker workOrderId={id} photos={pickable} />}
        target={{ workOrderId: id }}
        groupByStage
        showStage
        emptyText="No photos yet. Add before / after photos below."
        testId="wo-photo-grid"
      />

      {/* Bids */}
      <Card className="mt-6" data-testid="wo-costs">
        <h2 className="mb-1 text-lg font-semibold">Cost (accounting)</h2>
        <p className="mb-3 text-sm text-gray-500">
          Completed work can post its cost as an actual expense: it shows in budget vs actual and the operating statement, and recoverable costs join the CAM reconciliation pool.
        </p>
        {wo.expenses.length > 0 && (
          <ul className="mb-4 space-y-1 text-sm">
            {wo.expenses.map((e) => (
              <li key={e.id} data-testid="wo-expense">
                {fmtDate(e.date)} · {CATEGORY[e.category].label} · <strong>{fmtCents(e.amountCents)}</strong> {e.recoverable ? <Badge tone="blue">Recoverable</Badge> : <Badge>Non-recoverable</Badge>}{" "}
                <Link href={`/accounting/expenses?propertyId=${wo.propertyId}`} className={linkCls}>Expenses</Link>
              </li>
            ))}
          </ul>
        )}
        {wo.status === "COMPLETED" ? (
          <Form action={postWorkOrderCost.bind(null, wo.id)} className="max-w-3xl">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <Field label="Amount (USD)" name="amount" required defaultValue={(() => { const b = wo.bids.find((x) => x.status === "accepted" && x.amount != null); const v = b?.amount ?? wo.nteAmount; return v != null ? Number(v).toFixed(2) : ""; })()} />
              <Field label="Invoice date" name="date" type="date" required defaultValue={todayIso()} />
              <SelectField label="GL category" name="category" defaultValue={wo.category === "Landscaping" ? "LANDSCAPING" : "REPAIRS_MAINTENANCE"} options={GL_CATEGORIES.map((c) => ({ value: c, label: CATEGORY[c].label }))} />
              <Field label="Invoice #" name="invoiceNumber" />
            </div>
            <CheckboxField label="Recoverable from tenants (common area)" name="recoverable" defaultChecked={!wo.unitId} hint={wo.unitId ? "In-suite work is usually the tenant's cost under an NNN lease." : undefined} />
            <SubmitButton pendingText="Posting…">{wo.expenses.length ? "Post another cost" : "Post cost to accounting"}</SubmitButton>
          </Form>
        ) : (
          !wo.expenses.length && <p className="text-sm text-gray-500">Available once the work order is completed.</p>
        )}
      </Card>

      <Card className="mt-6">
        <h2 className="mb-1 text-lg font-semibold">Vendor bids</h2>
        <p className="mb-4 text-sm text-gray-500">
          Accepting a bid assigns the vendor, sets the NTE amount to the bid, rejects the other open bids and, if work hasn&apos;t started, moves the work order to Pending vendor.
        </p>
        {wo.bids.length === 0 ? (
          <p className="mb-4 text-sm text-gray-500">No bids yet.</p>
        ) : (
          <table className="mb-6 w-full text-sm">
            <thead className="text-left text-xs uppercase text-gray-500">
              <tr>
                <th className="pb-2">Vendor</th>
                <th className="pb-2 text-right">Amount</th>
                <th className="pb-2 pl-6">Status</th>
                <th className="pb-2">Submitted</th>
                <th className="pb-2">Notes</th>
                <th className="pb-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {wo.bids.map((b) => (
                <tr key={b.id} className={cn("align-top", b.status === "accepted" && "bg-green-50")} data-bid-status={b.status}>
                  <td className="py-2 font-medium">{b.vendor.name}</td>
                  <td className="py-2 text-right">{b.amount != null ? money(Number(b.amount)) : "—"}</td>
                  <td className="py-2 pl-6"><Badge tone={bidTone[b.status as keyof typeof bidTone] ?? "gray"}>{b.status[0].toUpperCase() + b.status.slice(1)}</Badge></td>
                  <td className="py-2 text-gray-600">{b.submittedAt ? fmtDate(b.submittedAt) : "—"}</td>
                  <td className="py-2 text-gray-600">{b.notes ?? ""}</td>
                  <td className="py-2 text-right">
                    {open && b.status !== "accepted" && b.status !== "rejected" && (
                      <div className="flex items-start justify-end gap-2">
                        {b.amount != null && <ActionButton small tone="success" label="Accept" action={acceptBid.bind(null, id, b.id)} confirmMessage={hasAccepted ? "Another bid is already accepted. Accept this one instead?" : undefined} />}
                        <ActionButton small tone="danger" label="Reject" action={rejectBid.bind(null, id, b.id)} />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {open && (
          <Form action={addBid.bind(null, id)} className="max-w-3xl border-t border-gray-100 pt-4">
            <h3 className="text-sm font-semibold text-gray-700">Add a bid</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <SelectField label="Vendor" name="vendorId" required placeholder="Select a vendor…" options={vendors.map((v) => ({ value: v.id, label: v.specialties.length ? `${v.name} (${v.specialties.join(", ")})` : v.name }))} />
              <Field label="Amount (USD)" name="amount" type="number" step="0.01" min={0} hint="Leave blank to record a bid request" />
              <Field label="Notes" name="notes" />
            </div>
            <div><SubmitButton pendingText="Adding…">Add bid</SubmitButton></div>
          </Form>
        )}
      </Card>

      {/* Text messages */}
      <Card className="mt-6">
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Text messages</h2>
          <Link href={`/properties/${wo.property.id}/messages`} className={cn(linkCls, "text-sm")}>All texts for {wo.property.name}</Link>
        </div>
        <p className="mb-4 text-sm text-gray-500">
          The vendor is texted when assigned and when status, schedule or scope changes; tenant contacts who opted in get status updates. Replies land here.
        </p>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2" data-testid="wo-texts">
          {threads.length === 0 && <p className="text-sm text-gray-500">No texts yet.</p>}
          {threads.map((c) => (
            <Thread key={c.id} c={c} reply={sendReply.bind(null, c.id)} archive={archiveConversation.bind(null, c.id, !c.archivedAt)} showContext={false} />
          ))}
        </div>
        {recipientOptions.length > 0 ? (
          <Form action={startWorkOrderText.bind(null, id)} className="mt-4 max-w-3xl border-t border-gray-100 pt-4">
            <h3 className="text-sm font-semibold text-gray-700">New text</h3>
            <SelectField label="To" name="recipient" required placeholder="Choose who to text…" options={recipientOptions} />
            <TextAreaField label="Message" name="body" rows={2} mono={false} />
            <div><SubmitButton pendingText="Sending…">Send text</SubmitButton></div>
          </Form>
        ) : (
          <p className="mt-4 text-sm text-gray-500">Nobody on this work order can be texted yet: give the vendor a mobile number with SMS opt-in, or add opted-in tenant contacts on the lease.</p>
        )}
      </Card>

      {/* Activity */}
      <Card className="mt-6">
        <h2 className="mb-4 text-lg font-semibold">Activity</h2>
        <Form action={addNote.bind(null, id)} className="mb-6 max-w-2xl">
          <TextAreaField label="Add a note" name="message" rows={2} mono={false} />
          {vendorTextable && <CheckboxField label={`Also text this note to ${wo.vendor!.name}`} name="textVendor" />}
          <div><SubmitButton pendingText="Adding…">Add note</SubmitButton></div>
        </Form>
        <ul className="divide-y divide-gray-100 text-sm" data-testid="activity">
          {wo.events.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <div>
                <Badge tone={e.type === "NOTE" ? "amber" : e.type === "STATUS_CHANGE" ? "blue" : "gray"}>{eventLabel[e.type]}</Badge>{" "}
                <span className="text-gray-800">{e.message}</span>
              </div>
              <div className="whitespace-nowrap text-xs text-gray-500">
                {e.createdBy ? `${e.createdBy.name ?? e.createdBy.email} · ` : ""}
                {fmtDateTime(e.createdAt)}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
