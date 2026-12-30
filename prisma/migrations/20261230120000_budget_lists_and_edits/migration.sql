ALTER TYPE "BudgetRequestAction" ADD VALUE 'EDITED';
ALTER TABLE "BudgetRequest" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "items" JSONB;
ALTER TABLE "BudgetRequestEvent" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1;
CREATE TABLE "BudgetRequestRevision" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "requestId" TEXT NOT NULL,
 "revision" INTEGER NOT NULL,
 "snapshot" JSONB NOT NULL,
 "actorId" TEXT NOT NULL,
 "actorName" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "BudgetRequestRevision_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "BudgetRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BudgetRequestRevision_requestId_revision_key" ON "BudgetRequestRevision"("requestId","revision");
