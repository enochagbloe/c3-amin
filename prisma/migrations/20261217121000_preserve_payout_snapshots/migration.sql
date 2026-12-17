ALTER TABLE "PayoutItem" DROP CONSTRAINT "PayoutItem_requestId_fkey";
ALTER TABLE "PayoutItem" ADD CONSTRAINT "PayoutItem_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "BudgetRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PayoutItem" DROP CONSTRAINT "PayoutItem_externalApplicationId_fkey";
ALTER TABLE "PayoutItem" ADD CONSTRAINT "PayoutItem_externalApplicationId_fkey" FOREIGN KEY ("externalApplicationId") REFERENCES "ExternalBudgetApplication"("id") ON DELETE SET NULL ON UPDATE CASCADE;
