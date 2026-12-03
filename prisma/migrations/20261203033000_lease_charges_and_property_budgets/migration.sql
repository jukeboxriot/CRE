-- Lease charges rework: pro rata CAM/insurance/taxes/repairs with caps, property budgets and GLA.
--
-- Data migration for existing leases: the old monthly estimate columns are RENAMED (not dropped)
-- to the new fixed-monthly columns, and each existing lease keeps billing exactly what it did
-- before: a non-null estimate becomes method FIXED at that amount, a null estimate becomes
-- NOT_CHARGED, and repairs (which did not exist) become NOT_CHARGED. New leases default to PRO_RATA.

-- CreateEnum
CREATE TYPE "ChargeMethod" AS ENUM ('PRO_RATA', 'FIXED', 'NOT_CHARGED');

-- CreateEnum
CREATE TYPE "CapType" AS ENUM ('NONE', 'ANNUAL_AMOUNT', 'ANNUAL_INCREASE');

-- AlterTable: Property budgets (annual USD) and GLA override
ALTER TABLE "Property" ADD COLUMN     "budgetCam" DECIMAL(65,30),
ADD COLUMN     "budgetInsurance" DECIMAL(65,30),
ADD COLUMN     "budgetRepairs" DECIMAL(65,30),
ADD COLUMN     "budgetTaxes" DECIMAL(65,30),
ADD COLUMN     "glaOverride" DECIMAL(65,30);

-- Preserve existing estimates by renaming
ALTER TABLE "Lease" RENAME COLUMN "camEstimate" TO "camFixedMonthly";
ALTER TABLE "Lease" RENAME COLUMN "taxEstimate" TO "taxFixedMonthly";
ALTER TABLE "Lease" RENAME COLUMN "insuranceEst" TO "insuranceFixedMonthly";

-- AlterTable: new lease charge columns
ALTER TABLE "Lease" ADD COLUMN     "camCapAmount" DECIMAL(65,30),
ADD COLUMN     "camCapBaseYear" INTEGER,
ADD COLUMN     "camCapIncreasePct" DECIMAL(65,30),
ADD COLUMN     "camCapType" "CapType" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "camMethod" "ChargeMethod" NOT NULL DEFAULT 'PRO_RATA',
ADD COLUMN     "insuranceMethod" "ChargeMethod" NOT NULL DEFAULT 'PRO_RATA',
ADD COLUMN     "proRataOverridePct" DECIMAL(65,30),
ADD COLUMN     "repairCapAnnual" DECIMAL(65,30),
ADD COLUMN     "repairFixedMonthly" DECIMAL(65,30),
ADD COLUMN     "repairMethod" "ChargeMethod" NOT NULL DEFAULT 'PRO_RATA',
ADD COLUMN     "taxMethod" "ChargeMethod" NOT NULL DEFAULT 'PRO_RATA';

-- Backfill: keep pre-existing leases billing what they billed before
UPDATE "Lease" SET
  "camMethod"       = CASE WHEN "camFixedMonthly"       IS NOT NULL THEN 'FIXED'::"ChargeMethod" ELSE 'NOT_CHARGED'::"ChargeMethod" END,
  "insuranceMethod" = CASE WHEN "insuranceFixedMonthly" IS NOT NULL THEN 'FIXED'::"ChargeMethod" ELSE 'NOT_CHARGED'::"ChargeMethod" END,
  "taxMethod"       = CASE WHEN "taxFixedMonthly"       IS NOT NULL THEN 'FIXED'::"ChargeMethod" ELSE 'NOT_CHARGED'::"ChargeMethod" END,
  "repairMethod"    = 'NOT_CHARGED'::"ChargeMethod";
