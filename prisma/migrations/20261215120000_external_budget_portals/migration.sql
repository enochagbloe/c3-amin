-- AlterTable
ALTER TABLE "BudgetNotification" ADD COLUMN     "externalApplicationId" TEXT;

-- CreateTable
CREATE TABLE "ExternalBudgetLink" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'GHS',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "submissionCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalBudgetLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalBudgetApplication" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "submissionKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "neededBy" TIMESTAMP(3) NOT NULL,
    "items" JSONB NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "finalApproverId" TEXT NOT NULL,
    "status" "BudgetRequestStatus" NOT NULL DEFAULT 'PENDING_MAIN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalBudgetApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalBudgetEvent" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalBudgetEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExternalBudgetLink_tokenHash_key" ON "ExternalBudgetLink"("tokenHash");

-- CreateIndex
CREATE INDEX "ExternalBudgetLink_organizationId_expiresAt_idx" ON "ExternalBudgetLink"("organizationId", "expiresAt");

-- CreateIndex
CREATE INDEX "ExternalBudgetApplication_organizationId_reviewerId_status_idx" ON "ExternalBudgetApplication"("organizationId", "reviewerId", "status");

-- CreateIndex
CREATE INDEX "ExternalBudgetApplication_organizationId_finalApproverId_st_idx" ON "ExternalBudgetApplication"("organizationId", "finalApproverId", "status");

-- CreateIndex
CREATE INDEX "ExternalBudgetApplication_linkId_email_createdAt_idx" ON "ExternalBudgetApplication"("linkId", "email", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalBudgetApplication_linkId_submissionKey_key" ON "ExternalBudgetApplication"("linkId", "submissionKey");

-- CreateIndex
CREATE INDEX "ExternalBudgetEvent_applicationId_createdAt_idx" ON "ExternalBudgetEvent"("applicationId", "createdAt");

-- AddForeignKey
ALTER TABLE "BudgetNotification" ADD CONSTRAINT "BudgetNotification_externalApplicationId_fkey" FOREIGN KEY ("externalApplicationId") REFERENCES "ExternalBudgetApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalBudgetLink" ADD CONSTRAINT "ExternalBudgetLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalBudgetApplication" ADD CONSTRAINT "ExternalBudgetApplication_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalBudgetApplication" ADD CONSTRAINT "ExternalBudgetApplication_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "ExternalBudgetLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalBudgetEvent" ADD CONSTRAINT "ExternalBudgetEvent_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "ExternalBudgetApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

