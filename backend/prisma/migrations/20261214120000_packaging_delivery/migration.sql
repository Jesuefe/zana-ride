-- Packaging supply delivery: carrier, handover code, moto fare, receipt confirmation. Additive only.
-- Rollback:
--   ALTER TABLE "PackagingSupplyRequestItem" DROP COLUMN "receivedQty";
--   ALTER TABLE "PackagingSupplyRequest" DROP COLUMN "carrierName", DROP COLUMN "carrierPhone", DROP COLUMN "handoverCode",
--     DROP COLUMN "codeAttempts", DROP COLUMN "dispatchedAt", DROP COLUMN "dispatchedById", DROP COLUMN "tripRef",
--     DROP COLUMN "deliveryFee", DROP COLUMN "expenseId", DROP COLUMN "receivedAt", DROP COLUMN "receivedNote", DROP COLUMN "shortfall";
ALTER TABLE "PackagingSupplyRequest"
  ADD COLUMN "carrierName" TEXT,
  ADD COLUMN "carrierPhone" TEXT,
  ADD COLUMN "handoverCode" TEXT,
  ADD COLUMN "codeAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "dispatchedAt" TIMESTAMP(3),
  ADD COLUMN "dispatchedById" TEXT,
  ADD COLUMN "tripRef" TEXT,
  ADD COLUMN "deliveryFee" INTEGER,
  ADD COLUMN "expenseId" TEXT,
  ADD COLUMN "receivedAt" TIMESTAMP(3),
  ADD COLUMN "receivedNote" TEXT,
  ADD COLUMN "shortfall" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PackagingSupplyRequestItem" ADD COLUMN "receivedQty" INTEGER;
