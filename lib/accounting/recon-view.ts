/** Loads a reconciliation for display: live numbers for drafts, the frozen snapshot once finalized. */
import { prisma } from "@/lib/prisma";
import type { CategoryPool, LeaseRecon } from "./cam";
import { computeRecon } from "./service";

export interface ReconView {
  live: boolean;
  gla: number;
  occupancyPct: number;
  pools: CategoryPool[];
  totalRecoverableCents: number;
  totals: { recoverableCents: number; estimatesCents: number; balanceCents: number };
  landlordAbsorbedCents: number;
  leases: (LeaseRecon & { unitId: string; unitNumber: string; sqFt: number | null; startDate: Date; endDate: Date | null; propertyId: string })[];
}

export async function loadRecon(id: string, organizationId: string) {
  const recon = await prisma.camReconciliation.findFirst({
    where: { id, organizationId },
    include: { property: true, lines: true, charges: { select: { id: true, leaseId: true, amountCents: true, dueDate: true } }, organization: { select: { name: true } } },
  });
  if (!recon) return null;
  let view: ReconView;
  if (recon.status === "DRAFT" || !recon.snapshot) {
    const ctx = await computeRecon(prisma, organizationId, recon.propertyId, recon.year);
    if (!ctx) return null;
    view = {
      live: true,
      gla: ctx.gla,
      occupancyPct: ctx.recon.occupancyPct,
      pools: ctx.recon.pools,
      totalRecoverableCents: ctx.recon.totalRecoverableCents,
      totals: ctx.recon.totals,
      landlordAbsorbedCents: ctx.recon.landlordAbsorbedCents,
      leases: ctx.recon.leases.map((l) => {
        const x = ctx.leases.get(l.leaseId)!;
        return { ...l, unitId: x.unit.id, unitNumber: x.unit.unitNumber, sqFt: x.unit.sqFt == null ? null : Number(x.unit.sqFt), startDate: x.lease.startDate, endDate: x.lease.endDate, propertyId: recon.propertyId };
      }),
    };
  } else {
    const snap = recon.snapshot as unknown as Omit<ReconView, "live" | "leases">;
    const leaseRows = await prisma.lease.findMany({ where: { id: { in: recon.lines.map((l) => l.leaseId) } }, include: { unit: true } });
    const byId = new Map(leaseRows.map((l) => [l.id, l]));
    view = {
      ...snap,
      live: false,
      leases: recon.lines
        .map((line) => {
          const d = line.detail as unknown as LeaseRecon;
          const l = byId.get(line.leaseId)!;
          return { ...d, unitId: l.unit.id, unitNumber: l.unit.unitNumber, sqFt: l.unit.sqFt == null ? null : Number(l.unit.sqFt), startDate: l.startDate, endDate: l.endDate, propertyId: recon.propertyId };
        })
        .sort((a, b) => a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true })),
    };
  }
  view.leases.sort((a, b) => a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true }));
  return { recon, view };
}
