-- Photos + checklists.
-- Hand-written from `prisma migrate diff` with safe backfills for any existing Checklist / Photo rows:
--   * organizationId is added nullable, backfilled (from the row's property / unit / work order / asset,
--     else the oldest organization), then made NOT NULL
--   * Checklist.updatedAt and Photo.storageKey get a temporary default so existing rows satisfy NOT NULL
-- Nothing is dropped. The one DropForeignKey below only re-creates ChecklistItem_checklistId_fkey with ON DELETE CASCADE.

-- CreateEnum
CREATE TYPE "PhotoStage" AS ENUM ('BEFORE', 'DURING', 'AFTER');

-- CreateEnum
CREATE TYPE "ChecklistItemType" AS ENUM ('PASS_FAIL', 'TEXT', 'NUMBER', 'PHOTO');

-- DropForeignKey
ALTER TABLE "ChecklistItem" DROP CONSTRAINT "ChecklistItem_checklistId_fkey";

-- AlterTable
ALTER TABLE "Checklist" ADD COLUMN     "completedById" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "organizationId" TEXT,
ADD COLUMN     "startedById" TEXT,
ADD COLUMN     "templateId" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "workOrderId" TEXT;

-- AlterTable
ALTER TABLE "ChecklistItem" ADD COLUMN     "answeredAt" TIMESTAMP(3),
ADD COLUMN     "itemType" "ChecklistItemType" NOT NULL DEFAULT 'PASS_FAIL',
ADD COLUMN     "numberMax" DECIMAL(65,30),
ADD COLUMN     "numberMin" DECIMAL(65,30),
ADD COLUMN     "numberUnit" TEXT,
ADD COLUMN     "numberValue" DECIMAL(65,30),
ADD COLUMN     "templateItemId" TEXT,
ADD COLUMN     "textValue" TEXT,
ADD COLUMN     "workOrderId" TEXT;

-- AlterTable
ALTER TABLE "Photo" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "displayKey" TEXT,
ADD COLUMN     "height" INTEGER,
ADD COLUMN     "mimeType" TEXT,
ADD COLUMN     "organizationId" TEXT,
ADD COLUMN     "originalName" TEXT,
ADD COLUMN     "sizeBytes" INTEGER,
ADD COLUMN     "stage" "PhotoStage",
ADD COLUMN     "storageKey" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "tags" TEXT[],
ADD COLUMN     "thumbKey" TEXT,
ADD COLUMN     "uploadedById" TEXT,
ADD COLUMN     "width" INTEGER;

-- Backfill + tighten
UPDATE "Checklist" c SET "organizationId" = COALESCE(
  (SELECT p."organizationId" FROM "Property" p WHERE p.id = c."propertyId"),
  (SELECT p."organizationId" FROM "Unit" u JOIN "Property" p ON p.id = u."propertyId" WHERE u.id = c."unitId"),
  (SELECT "id" FROM "Organization" ORDER BY "createdAt" ASC LIMIT 1));
ALTER TABLE "Checklist" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Checklist" ALTER COLUMN "updatedAt" DROP DEFAULT;

UPDATE "Photo" ph SET "organizationId" = COALESCE(
  (SELECT p."organizationId" FROM "Property" p WHERE p.id = ph."propertyId"),
  (SELECT p."organizationId" FROM "Unit" u JOIN "Property" p ON p.id = u."propertyId" WHERE u.id = ph."unitId"),
  (SELECT w."organizationId" FROM "WorkOrder" w WHERE w.id = ph."workOrderId"),
  (SELECT p."organizationId" FROM "Asset" a JOIN "Property" p ON p.id = a."propertyId" WHERE a.id = ph."assetId"),
  (SELECT "id" FROM "Organization" ORDER BY "createdAt" ASC LIMIT 1));
ALTER TABLE "Photo" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Photo" ALTER COLUMN "storageKey" DROP DEFAULT;

-- CreateTable
CREATE TABLE "ChecklistTemplate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" "ChecklistType" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChecklistTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChecklistTemplateItem" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "itemType" "ChecklistItemType" NOT NULL DEFAULT 'PASS_FAIL',
    "requiresPhoto" BOOLEAN NOT NULL DEFAULT false,
    "numberUnit" TEXT,
    "numberMin" DECIMAL(65,30),
    "numberMax" DECIMAL(65,30),

    CONSTRAINT "ChecklistTemplateItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChecklistTemplateItem_templateId_order_idx" ON "ChecklistTemplateItem"("templateId", "order");

-- CreateIndex
CREATE INDEX "Checklist_organizationId_createdAt_idx" ON "Checklist"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Checklist_propertyId_idx" ON "Checklist"("propertyId");

-- CreateIndex
CREATE INDEX "ChecklistItem_checklistId_order_idx" ON "ChecklistItem"("checklistId", "order");

-- CreateIndex
CREATE INDEX "Photo_organizationId_takenAt_idx" ON "Photo"("organizationId", "takenAt");

-- CreateIndex
CREATE INDEX "Photo_propertyId_idx" ON "Photo"("propertyId");

-- CreateIndex
CREATE INDEX "Photo_workOrderId_idx" ON "Photo"("workOrderId");

-- CreateIndex
CREATE INDEX "Photo_checklistItemId_idx" ON "Photo"("checklistItemId");

-- AddForeignKey
ALTER TABLE "Photo" ADD CONSTRAINT "Photo_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Photo" ADD CONSTRAINT "Photo_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistTemplate" ADD CONSTRAINT "ChecklistTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistTemplateItem" ADD CONSTRAINT "ChecklistTemplateItem_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checklist" ADD CONSTRAINT "Checklist_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checklist" ADD CONSTRAINT "Checklist_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checklist" ADD CONSTRAINT "Checklist_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checklist" ADD CONSTRAINT "Checklist_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checklist" ADD CONSTRAINT "Checklist_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checklist" ADD CONSTRAINT "Checklist_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checklist" ADD CONSTRAINT "Checklist_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_checklistId_fkey" FOREIGN KEY ("checklistId") REFERENCES "Checklist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_templateItemId_fkey" FOREIGN KEY ("templateItemId") REFERENCES "ChecklistTemplateItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

