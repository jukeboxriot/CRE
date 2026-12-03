-- Photos can now be LINKED to work orders instead of being moved onto them.
-- Photo.workOrderId now means "uploaded directly to this work order" (the work order owns the photo).

-- CreateTable
CREATE TABLE "WorkOrderPhoto" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "photoId" TEXT NOT NULL,
    "stage" "PhotoStage",
    "caption" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkOrderPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorkOrderPhoto_photoId_idx" ON "WorkOrderPhoto"("photoId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkOrderPhoto_workOrderId_photoId_key" ON "WorkOrderPhoto"("workOrderId", "photoId");

-- AddForeignKey
ALTER TABLE "WorkOrderPhoto" ADD CONSTRAINT "WorkOrderPhoto_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrderPhoto" ADD CONSTRAINT "WorkOrderPhoto_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: photos that belong to a checklist item AND were attached to the work order spawned from it
-- were "moved" onto the work order. They keep their checklist-item owner and become links; the
-- before/during/after tag they carried was really a work-order phase, so it moves onto the link.
INSERT INTO "WorkOrderPhoto" ("id", "workOrderId", "photoId", "stage")
SELECT gen_random_uuid()::text, p."workOrderId", p."id", p."stage"
FROM "Photo" p
WHERE p."workOrderId" IS NOT NULL AND p."checklistItemId" IS NOT NULL;

UPDATE "Photo"
SET "workOrderId" = NULL, "stage" = NULL
WHERE "workOrderId" IS NOT NULL AND "checklistItemId" IS NOT NULL;

-- Photos with a work order and no checklist item were uploaded straight to the work order: they stay owned by it.
