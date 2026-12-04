import { formatPhone } from "@/lib/sms/phone";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getOrganization } from "@/lib/org";
import { startOfTodayUtc } from "@/lib/calc";
import { fmtDate } from "@/lib/format";
import { isOpenStatus } from "@/lib/work-orders";
import { Badge, Card, PageHeader, btnPrimary, linkCls } from "@/components/ui";
import { DeleteButton } from "@/components/form";
import { deleteVendor } from "./actions";

export default async function VendorsPage() {
  const org = await getOrganization();
  const vendors = await prisma.vendor.findMany({
    where: { organizationId: org.id },
    orderBy: { name: "asc" },
    include: { workOrders: { select: { status: true } }, _count: { select: { bids: true } } },
  });
  const today = startOfTodayUtc();

  return (
    <div>
      <PageHeader
        title="Vendors"
        sub={`${vendors.length} vendor${vendors.length === 1 ? "" : "s"}`}
        actions={<Link href="/vendors/new" className={btnPrimary}>Add vendor</Link>}
      />
      <Card className="overflow-x-auto p-0">
        {vendors.length === 0 ? (
          <p className="p-6 text-sm text-gray-600">No vendors yet. Add one so work orders can be assigned.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Vendor</th>
                <th className="px-4 py-3">Trades</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">COI</th>
                <th className="px-4 py-3 text-right">Open work orders</th>
                <th className="px-4 py-3 text-right">Bids</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {vendors.map((v) => {
                const open = v.workOrders.filter((w) => isOpenStatus(w.status)).length;
                const coiExpired = v.coiExpiry && v.coiExpiry < today;
                return (
                  <tr key={v.id} className="align-top hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium">{v.name}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {v.specialties.length ? v.specialties.map((t) => <Badge key={t} tone="blue">{t}</Badge>) : <span className="text-gray-400">—</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {v.contactName && <div>{v.contactName}</div>}
                      {v.phone && <div>{formatPhone(v.phone)} {v.smsOptIn && <Badge tone="green">SMS</Badge>}</div>}
                      {v.email && <div>{v.email}</div>}
                      {!v.contactName && !v.phone && !v.email && "—"}
                    </td>
                    <td className="px-4 py-3">
                      {v.coiExpiry ? (coiExpired ? <Badge tone="red">Expired {fmtDate(v.coiExpiry)}</Badge> : <span className="text-gray-600">{fmtDate(v.coiExpiry)}</span>) : <span className="text-gray-400">—</span>}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {open ? <Link href={`/work-orders?vendor=${v.id}`} className={linkCls}>{open}</Link> : 0}
                    </td>
                    <td className="px-4 py-3 text-right">{v._count.bids}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-4">
                        <Link href={`/vendors/${v.id}/edit`} className={linkCls}>Edit</Link>
                        <DeleteButton action={deleteVendor.bind(null, v.id)} confirmMessage={`Delete ${v.name}?`} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
