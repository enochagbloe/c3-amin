ALTER TABLE "Organization" ADD COLUMN "reportMasterAccess" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN "reportCashierAccess" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE "CashReportDetails" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "organizationId" TEXT NOT NULL,
 "requestId" TEXT,
 "externalApplicationId" TEXT,
 "pcv" TEXT NOT NULL DEFAULT '',
 "code" TEXT NOT NULL DEFAULT '',
 "comments" TEXT NOT NULL DEFAULT '',
 "allocations" JSONB NOT NULL,
 "recordedById" TEXT NOT NULL,
 "recordedByName" TEXT NOT NULL,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "CashReportDetails_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "CashReportDetails_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "BudgetRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "CashReportDetails_externalApplicationId_fkey" FOREIGN KEY ("externalApplicationId") REFERENCES "ExternalBudgetApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "CashReportDetails_one_source" CHECK (("requestId" IS NOT NULL)::int + ("externalApplicationId" IS NOT NULL)::int = 1)
);
CREATE UNIQUE INDEX "CashReportDetails_requestId_key" ON "CashReportDetails"("requestId");
CREATE UNIQUE INDEX "CashReportDetails_externalApplicationId_key" ON "CashReportDetails"("externalApplicationId");
CREATE INDEX "CashReportDetails_organizationId_idx" ON "CashReportDetails"("organizationId");
