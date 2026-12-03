import Link from "next/link";
import { Badge } from "@/components/ui";
import { CLASS_LABEL, STATUS_LABEL, STATUS_TONE, SUBTYPE_LABEL, type HvacClass, type HvacStatus, type HvacSubtype } from "@/lib/hvac";
import { cn } from "@/lib/utils";

const SUBTYPE_TONE: Record<HvacSubtype, string> = {
  RTU: "bg-sky-100 text-sky-800",
  SPLIT_SYSTEM: "bg-indigo-100 text-indigo-800",
  MINI_SPLIT: "bg-teal-100 text-teal-800",
  EXHAUST: "bg-orange-100 text-orange-800",
  MAKE_UP_AIR: "bg-violet-100 text-violet-800",
};

export function SubtypeBadge({ subtype }: { subtype: HvacSubtype }) {
  return (
    <span data-testid="subtype-badge" data-subtype={subtype} className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-medium", SUBTYPE_TONE[subtype])}>
      {SUBTYPE_LABEL[subtype]}
    </span>
  );
}
export const ClassBadge = ({ equipmentClass }: { equipmentClass: HvacClass }) => <Badge tone="gray">{CLASS_LABEL[equipmentClass]}</Badge>;
export const StatusBadge = ({ status }: { status: HvacStatus }) => <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;

/** Thumbnail (or a placeholder) that links to the unit. */
export function UnitThumb({ photoId, href, size = "h-14 w-20" }: { photoId: string | null; href?: string; size?: string }) {
  const body = photoId ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/api/photos/${photoId}/thumb`} alt="" loading="lazy" className={cn(size, "rounded object-cover ring-1 ring-gray-200")} data-testid="hvac-thumb" />
  ) : (
    <span className={cn(size, "flex items-center justify-center rounded bg-gray-100 text-[10px] text-gray-400 ring-1 ring-gray-200")} data-testid="hvac-thumb-empty">No photo</span>
  );
  return href ? <Link href={href} tabIndex={-1} aria-hidden="true">{body}</Link> : body;
}
