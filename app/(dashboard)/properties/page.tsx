import Link from "next/link";
import { getOrganization } from "@/lib/org";
import { loadProperties, summarizeProperty } from "@/lib/portfolio";
import { money, pct, titleCase } from "@/lib/format";
import { Badge, Card, OccupancyBar, PageHeader, btnPrimary, btnSecondary, linkCls } from "@/components/ui";

export default async function PropertiesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const org = await getOrganization();
  const properties = await loadProperties(org.id, q);
  const rows = properties.map((p) => ({ p, s: summarizeProperty(p) }));
  const totalRent = rows.reduce((sum, r) => sum + r.s.annualBaseRent, 0);

  return (
    <div>
      <PageHeader
        title="Properties"
        sub={`${properties.length} ${properties.length === 1 ? "property" : "properties"}${q ? ` matching “${q}”` : ""}`}
        actions={
          <Link href="/properties/new" className={btnPrimary}>
            Add property
          </Link>
        }
      />

      <form action="/properties" className="mb-4 flex gap-2">
        <input
          type="search"
          name="q"
          defaultValue={q ?? ""}
          placeholder="Search name, address, city, ZIP or tenant"
          className="w-full max-w-md rounded-md border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
        <button type="submit" className={btnSecondary}>Search</button>
        {q && <Link href="/properties" className="self-center text-sm text-gray-600 hover:text-gray-900">Clear</Link>}
      </form>

      <Card className="overflow-x-auto p-0">
        {rows.length === 0 ? (
          <p className="p-6 text-sm text-gray-600">
            {q ? "No properties match your search." : "No properties yet."}
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Property</th>
                <th className="px-4 py-3">Address</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3 text-right">Units</th>
                <th className="px-4 py-3">Occupancy</th>
                <th className="px-4 py-3 text-right">Annual base rent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map(({ p, s }) => (
                <tr key={p.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium">
                    <Link href={`/properties/${p.id}`} className={linkCls}>{p.name}</Link>
                  </td>
                  <td className="px-4 py-3 text-gray-600">{p.address}, {p.city}, {p.state} {p.zip}</td>
                  <td className="px-4 py-3"><Badge tone="blue">{titleCase(p.propertyType)}</Badge></td>
                  <td className="px-4 py-3 text-right">{s.unitCount}</td>
                  <td className="px-4 py-3">
                    {s.unitCount === 0 ? (
                      <span className="text-gray-400">—</span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="w-10 text-right">{pct(s.occupancy.ratio)}</span>
                        <OccupancyBar ratio={s.occupancy.ratio} />
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">{money(s.annualBaseRent)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-gray-50 text-sm font-semibold">
              <tr>
                <td className="px-4 py-3" colSpan={5}>Total</td>
                <td className="px-4 py-3 text-right">{money(totalRent)}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </Card>
    </div>
  );
}
