-- Accounting: budgets, expenses, tenant charges + payments (AR), lease recovery terms, CAM reconciliations, lease security deposit.
-- Money in the new tables is integer cents.
-- CreateEnum
CREATE TYPE "GlCategory" AS ENUM ('LANDSCAPING', 'SNOW_REMOVAL', 'PARKING_LOT', 'COMMON_UTILITIES', 'SECURITY', 'JANITORIAL', 'REPAIRS_MAINTENANCE', 'INSURANCE', 'REAL_ESTATE_TAXES', 'MANAGEMENT_FEE', 'ADMIN_FEE', 'NON_RECOVERABLE');

-- CreateEnum
CREATE TYPE "TenantChargeType" AS ENUM ('BASE_RENT', 'CAM', 'INSURANCE', 'TAXES', 'REPAIRS', 'CAM_TRUE_UP', 'LATE_FEE', 'OTHER');

-- CreateEnum
CREATE TYPE "StopType" AS ENUM ('NONE', 'BASE_YEAR', 'EXPENSE_STOP');

-- CreateEnum
CREATE TYPE "ReconCapType" AS ENUM ('NONE', 'CUMULATIVE', 'NON_CUMULATIVE', 'FIXED_AMOUNT');

-- CreateEnum
CREATE TYPE "ReconStatus" AS ENUM ('DRAFT', 'FINALIZED', 'BILLED');

-- AlterTable
ALTER TABLE "Lease" ADD COLUMN     "securityDeposit" DECIMAL(65,30);

-- CreateTable
CREATE TABLE "Budget" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Budget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetLine" (
    "id" TEXT NOT NULL,
    "budgetId" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "category" "GlCategory" NOT NULL,
    "description" TEXT,
    "recoverable" BOOLEAN NOT NULL DEFAULT true,
    "monthlyCents" INTEGER[],

    CONSTRAINT "BudgetLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "category" "GlCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "recoverable" BOOLEAN NOT NULL DEFAULT true,
    "vendorId" TEXT,
    "workOrderId" TEXT,
    "invoiceNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenantCharge" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "type" "TenantChargeType" NOT NULL,
    "period" TIMESTAMP(3),
    "dueDate" TIMESTAMP(3) NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "description" TEXT,
    "camReconciliationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TenantCharge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "method" TEXT,
    "reference" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaseRecoveryTerms" (
    "id" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "grossUpPct" DECIMAL(65,30),
    "adminFeePct" DECIMAL(65,30),
    "adminFeeOnTaxesInsurance" BOOLEAN NOT NULL DEFAULT false,
    "stopType" "StopType" NOT NULL DEFAULT 'NONE',
    "baseYear" INTEGER,
    "baseYearAmountCents" INTEGER,
    "expenseStopPsfCents" INTEGER,
    "capType" "ReconCapType" NOT NULL DEFAULT 'NONE',
    "capPct" DECIMAL(65,30),
    "capBaseYear" INTEGER,
    "capBaseAmountCents" INTEGER,
    "priorYearControllableCents" INTEGER,
    "excludedCategories" "GlCategory"[],
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaseRecoveryTerms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CamReconciliation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "status" "ReconStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "finalizedAt" TIMESTAMP(3),
    "billedAt" TIMESTAMP(3),
    "snapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CamReconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CamReconciliationLine" (
    "id" TEXT NOT NULL,
    "reconciliationId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "recoverableCents" INTEGER NOT NULL,
    "estimatesCents" INTEGER NOT NULL,
    "balanceCents" INTEGER NOT NULL,
    "detail" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CamReconciliationLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Budget_propertyId_year_key" ON "Budget"("propertyId", "year");

-- CreateIndex
CREATE INDEX "BudgetLine_budgetId_order_idx" ON "BudgetLine"("budgetId", "order");

-- CreateIndex
CREATE INDEX "Expense_propertyId_date_idx" ON "Expense"("propertyId", "date");

-- CreateIndex
CREATE INDEX "Expense_workOrderId_idx" ON "Expense"("workOrderId");

-- CreateIndex
CREATE INDEX "TenantCharge_propertyId_dueDate_idx" ON "TenantCharge"("propertyId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "TenantCharge_leaseId_type_period_key" ON "TenantCharge"("leaseId", "type", "period");

-- CreateIndex
CREATE INDEX "Payment_leaseId_date_idx" ON "Payment"("leaseId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "LeaseRecoveryTerms_leaseId_key" ON "LeaseRecoveryTerms"("leaseId");

-- CreateIndex
CREATE UNIQUE INDEX "CamReconciliation_propertyId_year_key" ON "CamReconciliation"("propertyId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "CamReconciliationLine_reconciliationId_leaseId_key" ON "CamReconciliationLine"("reconciliationId", "leaseId");

-- AddForeignKey
ALTER TABLE "Budget" ADD CONSTRAINT "Budget_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Budget" ADD CONSTRAINT "Budget_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetLine" ADD CONSTRAINT "BudgetLine_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "Budget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantCharge" ADD CONSTRAINT "TenantCharge_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantCharge" ADD CONSTRAINT "TenantCharge_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantCharge" ADD CONSTRAINT "TenantCharge_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantCharge" ADD CONSTRAINT "TenantCharge_camReconciliationId_fkey" FOREIGN KEY ("camReconciliationId") REFERENCES "CamReconciliation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseRecoveryTerms" ADD CONSTRAINT "LeaseRecoveryTerms_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CamReconciliation" ADD CONSTRAINT "CamReconciliation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CamReconciliation" ADD CONSTRAINT "CamReconciliation_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CamReconciliationLine" ADD CONSTRAINT "CamReconciliationLine_reconciliationId_fkey" FOREIGN KEY ("reconciliationId") REFERENCES "CamReconciliation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CamReconciliationLine" ADD CONSTRAINT "CamReconciliationLine_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Budget lines always hold 12 months.
ALTER TABLE "BudgetLine" ADD CONSTRAINT "BudgetLine_12_months" CHECK (array_length("monthlyCents", 1) = 12);
