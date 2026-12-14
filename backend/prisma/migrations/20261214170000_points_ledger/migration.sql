-- Additive. Rollback: drop the added columns.
ALTER TABLE "ZanaPoints" ADD COLUMN IF NOT EXISTS "spendCarry" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "PointTransaction" ADD COLUMN IF NOT EXISTS "orderId" TEXT;
ALTER TABLE "PointTransaction" ADD COLUMN IF NOT EXISTS "deliveryId" TEXT;
ALTER TABLE "PointTransaction" ADD COLUMN IF NOT EXISTS "rwfValue" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "PointTransaction" ADD COLUMN IF NOT EXISTS "sourceKey" TEXT;
ALTER TABLE "PointTransaction" ADD COLUMN IF NOT EXISTS "spendRwf" INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS "PointTransaction_sourceKey_key" ON "PointTransaction"("sourceKey");
