import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrganization } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import type { GlCategory } from "@/lib/accounting/categories";
import { PageHeader } from "@/components/ui";
import { BudgetEditor } from "@/components/accounting/BudgetEditor";
import { saveBudget } from "../../../actions";

export default async function EditBudget({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const org = await getOrganization();
  const b = await prisma.budget.findFirst({ where: { id, organizationId: org.id }, include: { property: { select: { name: true } }, lines: { orderBy: { order: "asc" } } } });
  if (!b) notFound();
  return (
    <div>
      <p className="mb-2 text-sm"><Link href={`/accounting/budgets/${b.id}`} className="text-blue-700 hover:underline">← {b.property.name} · {b.year}</Link></p>
      <PageHeader title={`Edit ${b.year} budget`} sub={`${b.property.name} · monthly amounts in USD; flag each line recoverable or non-recoverable`} />
      <BudgetEditor
        action={saveBudget.bind(null, b.id)}
        notes={b.notes}
        cancelHref={`/accounting/budgets/${b.id}`}
        initial={b.lines.map((l) => ({ category: l.category as GlCategory, description: l.description ?? "", recoverable: l.recoverable, monthly: l.monthlyCents.map((c) => (c / 100).toFixed(2).replace(/\.00$/, "")) }))}
      />
    </div>
  );
}
