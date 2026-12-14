-- Additive. Rollback: ALTER TABLE "Order" DROP COLUMN "serviceCharge";
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "serviceCharge" INTEGER NOT NULL DEFAULT 0;
