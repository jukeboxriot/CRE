-- Removes all accounting data (keeps properties, leases, work orders...). Used to re-run scripts/seed-accounting.ts.
BEGIN;
DELETE FROM "TenantCharge";
DELETE FROM "Payment";
DELETE FROM "CamReconciliationLine";
DELETE FROM "CamReconciliation";
DELETE FROM "LeaseRecoveryTerms";
DELETE FROM "Expense";
DELETE FROM "BudgetLine";
DELETE FROM "Budget";
UPDATE "Lease" SET "securityDeposit" = NULL;
COMMIT;
