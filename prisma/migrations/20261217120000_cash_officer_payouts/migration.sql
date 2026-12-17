-- AlterTable
ALTER TABLE "ExpenseTracker" ADD COLUMN     "externalApplicationId" TEXT;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "approvalStages" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "budgetCashOfficerId" TEXT;

-- AlterTable
ALTER TABLE "BudgetRequest" ADD COLUMN     "approvalStages" INTEGER NOT NULL DEFAULT 2;

-- AlterTable
ALTER TABLE "BudgetNotification" ADD COLUMN     "cashOnly" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ExternalBudgetApplication" ADD COLUMN     "approvalStages" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "cashStatus" "CashStatus" NOT NULL DEFAULT 'NOT_RELEASED',
ADD COLUMN     "collectedAt" TIMESTAMP(3),
ADD COLUMN     "handedOverAt" TIMESTAMP(3),
ADD COLUMN     "paymentReference" TEXT,
ADD COLUMN     "receiptConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "receiptEmailStatus" TEXT,
ADD COLUMN     "receiptExpiresAt" TIMESTAMP(3),
ADD COLUMN     "receiptLastSentAt" TIMESTAMP(3),
ADD COLUMN     "receiptTokenHash" TEXT,
ALTER COLUMN "finalApproverId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "PayoutBatch" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "collectedAt" TIMESTAMP(3),
    "bankReference" TEXT,

    CONSTRAINT "PayoutBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayoutItem" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "requestId" TEXT,
    "externalApplicationId" TEXT,
    "recipientName" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "approvalEvidence" JSONB NOT NULL,

    CONSTRAINT "PayoutItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayoutItem_requestId_key" ON "PayoutItem"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "PayoutItem_externalApplicationId_key" ON "PayoutItem"("externalApplicationId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseTracker_externalApplicationId_key" ON "ExpenseTracker"("externalApplicationId");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalBudgetApplication_receiptTokenHash_key" ON "ExternalBudgetApplication"("receiptTokenHash");

-- AddForeignKey
ALTER TABLE "ExpenseTracker" ADD CONSTRAINT "ExpenseTracker_externalApplicationId_fkey" FOREIGN KEY ("externalApplicationId") REFERENCES "ExternalBudgetApplication"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutBatch" ADD CONSTRAINT "PayoutBatch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutItem" ADD CONSTRAINT "PayoutItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "PayoutBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutItem" ADD CONSTRAINT "PayoutItem_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "BudgetRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutItem" ADD CONSTRAINT "PayoutItem_externalApplicationId_fkey" FOREIGN KEY ("externalApplicationId") REFERENCES "ExternalBudgetApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

