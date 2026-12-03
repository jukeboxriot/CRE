import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { loadHvacPhotoViews, loadPhotoViews, loadWorkOrderPhotoViews } from "@/lib/photos/queries";
import type { ReactNode } from "react";
import { Card } from "@/components/ui";
import PhotoGallery from "./PhotoGallery";
import PhotoUploader from "./PhotoUploader";

const LIMIT = 60;

/** Gallery + uploader card. Server component: loads photos, hands serialisable views to the client gallery. */
export default async function PhotoSection({
  title = "Photos",
  where,
  target,
  units,
  groupByStage,
  showStage,
  newestFirst,
  emptyText,
  testId,
  workOrderId,
  hvacUnitId,
  tagOptions,
  extra,
}: {
  title?: string;
  where: Prisma.PhotoWhereInput;
  target: { propertyId?: string; unitId?: string; workOrderId?: string; checklistItemId?: string; hvacUnitId?: string };
  units?: { id: string; label: string }[];
  groupByStage?: boolean;
  showStage?: boolean;
  newestFirst?: boolean;
  emptyText?: string;
  testId?: string;
  /** Work order gallery: show photos uploaded to it plus photos linked from elsewhere. */
  workOrderId?: string;
  /** HVAC unit gallery: photos uploaded to it plus linked property / suite photos. */
  hvacUnitId?: string;
  tagOptions?: { value: string; label: string }[];
  /** Rendered between the gallery and the uploader (e.g. the existing-photo picker). */
  extra?: ReactNode;
}) {
  const org = (where as { organizationId?: string }).organizationId ?? "";
  const [photos, total] = workOrderId
    ? await loadWorkOrderPhotoViews(org, workOrderId).then((v) => [v.slice(0, LIMIT), v.length] as const)
    : hvacUnitId
      ? await loadHvacPhotoViews(org, hvacUnitId).then((v) => [v.slice(0, LIMIT), v.length] as const)
      : await Promise.all([loadPhotoViews(where, { take: LIMIT, newestFirst }), prisma.photo.count({ where })]);
  return (
    <Card className="mt-6" >
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-lg font-semibold">{title}</h2>
        <span className="text-sm text-gray-500">{total} photo{total === 1 ? "" : "s"}{total > LIMIT ? ` · showing newest ${LIMIT}` : ""}</span>
      </div>
      <PhotoGallery photos={photos} groupByStage={groupByStage} emptyText={emptyText} testId={testId} />
      {extra}
      <div className="mt-4">
        <PhotoUploader target={target} units={units} showStage={showStage} tagOptions={tagOptions} />
      </div>
    </Card>
  );
}
