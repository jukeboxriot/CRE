import { getOrganization } from "@/lib/org";
import { csvFor, parseFilters, toCsv } from "@/lib/accounting/reports";

export const dynamic = "force-dynamic";

/** GET /api/accounting/export?report=rent-roll|operating|noi|variance|expirations|aging|expenses&from=&to=&asOf=&propertyId=&by= */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const sp = Object.fromEntries(url.searchParams.entries());
  const org = await getOrganization();
  const out = await csvFor(sp.report ?? "", org.id, parseFilters(sp));
  if (!out) return new Response("Unknown report", { status: 400 });
  return new Response(toCsv(out.rows), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${out.name}.csv"`, "Cache-Control": "no-store" },
  });
}
