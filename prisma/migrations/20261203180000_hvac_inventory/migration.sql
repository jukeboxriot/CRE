-- HVAC inventory: equipment per property (optionally per suite), photos owned by / linked to a unit, optional work order -> unit link.
-- CreateEnum
CREATE TYPE "HvacClass" AS ENUM ('AC', 'HOOD');

-- CreateEnum
CREATE TYPE "HvacSubtype" AS ENUM ('RTU', 'SPLIT_SYSTEM', 'MINI_SPLIT', 'EXHAUST', 'MAKE_UP_AIR');

-- CreateEnum
CREATE TYPE "HvacStatus" AS ENUM ('ACTIVE', 'NEEDS_REPAIR', 'OUT_OF_SERVICE', 'REMOVED');

-- AlterTable
ALTER TABLE "Photo" ADD COLUMN     "hvacUnitId" TEXT;

-- AlterTable
ALTER TABLE "WorkOrder" ADD COLUMN     "hvacUnitId" TEXT;

-- CreateTable
CREATE TABLE "HvacUnit" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT,
    "tag" TEXT NOT NULL,
    "equipmentClass" "HvacClass" NOT NULL,
    "subtype" "HvacSubtype" NOT NULL,
    "manufacturer" TEXT,
    "model" TEXT,
    "serialNumber" TEXT,
    "tonnage" DECIMAL(65,30),
    "cfm" INTEGER,
    "heatType" TEXT,
    "refrigerant" TEXT,
    "installDate" TIMESTAMP(3),
    "warrantyExpiry" TIMESTAMP(3),
    "location" TEXT,
    "status" "HvacStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastServiceDate" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HvacUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HvacUnitPhoto" (
    "id" TEXT NOT NULL,
    "hvacUnitId" TEXT NOT NULL,
    "photoId" TEXT NOT NULL,
    "caption" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HvacUnitPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HvacUnit_propertyId_equipmentClass_idx" ON "HvacUnit"("propertyId", "equipmentClass");

-- CreateIndex
CREATE INDEX "HvacUnit_unitId_idx" ON "HvacUnit"("unitId");

-- CreateIndex
CREATE UNIQUE INDEX "HvacUnit_propertyId_tag_key" ON "HvacUnit"("propertyId", "tag");

-- CreateIndex
CREATE INDEX "HvacUnitPhoto_photoId_idx" ON "HvacUnitPhoto"("photoId");

-- CreateIndex
CREATE UNIQUE INDEX "HvacUnitPhoto_hvacUnitId_photoId_key" ON "HvacUnitPhoto"("hvacUnitId", "photoId");

-- CreateIndex
CREATE INDEX "Photo_hvacUnitId_idx" ON "Photo"("hvacUnitId");

-- AddForeignKey
ALTER TABLE "Photo" ADD CONSTRAINT "Photo_hvacUnitId_fkey" FOREIGN KEY ("hvacUnitId") REFERENCES "HvacUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_hvacUnitId_fkey" FOREIGN KEY ("hvacUnitId") REFERENCES "HvacUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HvacUnit" ADD CONSTRAINT "HvacUnit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HvacUnit" ADD CONSTRAINT "HvacUnit_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HvacUnit" ADD CONSTRAINT "HvacUnit_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HvacUnitPhoto" ADD CONSTRAINT "HvacUnitPhoto_hvacUnitId_fkey" FOREIGN KEY ("hvacUnitId") REFERENCES "HvacUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HvacUnitPhoto" ADD CONSTRAINT "HvacUnitPhoto_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Valid class / subtype pairs (Prisma can't express CHECK constraints, so they live here; zod enforces the same in the app).
ALTER TABLE "HvacUnit" ADD CONSTRAINT "HvacUnit_class_subtype_check" CHECK (
    ("equipmentClass" = 'AC'   AND "subtype" IN ('RTU', 'SPLIT_SYSTEM', 'MINI_SPLIT'))
 OR ("equipmentClass" = 'HOOD' AND "subtype" IN ('EXHAUST', 'MAKE_UP_AIR'))
);

-- Capacity is class-specific: tonnage for A/C, CFM for hood ventilation; both positive when present.
ALTER TABLE "HvacUnit" ADD CONSTRAINT "HvacUnit_capacity_check" CHECK (
    ("tonnage" IS NULL OR ("equipmentClass" = 'AC' AND "tonnage" > 0))
AND ("cfm"     IS NULL OR ("equipmentClass" = 'HOOD' AND "cfm" > 0))
);

-- Refrigerant only applies to A/C.
ALTER TABLE "HvacUnit" ADD CONSTRAINT "HvacUnit_refrigerant_check" CHECK ("refrigerant" IS NULL OR "equipmentClass" = 'AC');
